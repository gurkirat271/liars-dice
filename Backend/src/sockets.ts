import type { Server, Socket } from "socket.io";
import { hashToken, shortCode } from "./auth.ts";
import type { Config } from "./config.ts";
import { TEAM_COUNTS } from "./game/bracket.ts";
import { RuleError, type Roll } from "./game/rules.ts";
import { NormalRoom } from "./rooms/normal.ts";
import type { Room, RoomDeps } from "./rooms/room.ts";
import { TournamentRoom } from "./rooms/tournament.ts";
import type { Ack } from "./shared/protocol.ts";
import type { Store, User } from "./store/types.ts";

interface SocketData {
	userId: string;
	code: string | null;
	/** Big screen: public information only, and not a member. */
	screen: boolean;
	watching: string | null;
}

const IDLE_MS = 30 * 60_000;

type Payload = Record<string, unknown>;

const str = (v: unknown, max = 40) => {
	if (typeof v !== "string" || !v || v.length > max)
		throw new RuleError("Bad request");
	return v;
};
const int = (v: unknown, min = 0) => {
	if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min)
		throw new RuleError("Enter a whole number");
	return v;
};
const role = (v: unknown) => (v === "watcher" ? "watcher" : "player");

export function createGame(
	io: Server,
	store: Store,
	config: Config,
	roll: Roll,
) {
	const rooms = new Map<string, Room>();
	/** socket ids subscribed to each room */
	const audience = new Map<string, Set<Socket>>();
	const dirty = new Set<Room>();

	function push(socket: Socket) {
		const d = socket.data as SocketData;
		const room = d.code ? rooms.get(d.code) : undefined;
		if (room)
			socket.emit(
				"state",
				room.view(d.screen ? null : d.userId, d.watching),
			);
	}

	const deps: RoomDeps = {
		store,
		config,
		roll,
		// Several changes in one tick are sent as one update.
		changed(room) {
			if (!dirty.size) {
				setImmediate(() => {
					for (const r of dirty) audience.get(r.code)?.forEach(push);
					dirty.clear();
				});
			}
			dirty.add(room);
		},
		coinsChanged(userIds) {
			for (const id of new Set(userIds)) {
				store
					.userById(id)
					.then(
						(u) => u && io.to(`user:${id}`).emit("coins", u.coins),
					)
					// An unhandled rejection here would take down the server and every running match.
					.catch((e) => console.error("coins update:", e));
			}
		},
	};

	function roomByCode(code: unknown): Room {
		const room = rooms.get(str(code, 8).toUpperCase());
		if (!room) throw new RuleError("No room with that code");
		return room;
	}

	function unsubscribe(socket: Socket) {
		const d = socket.data as SocketData;
		if (!d.code) return;
		const room = rooms.get(d.code);
		audience.get(d.code)?.delete(socket);
		const member = room?.members.get(d.userId);
		if (member && !d.screen)
			member.connections = Math.max(0, member.connections - 1);
		d.code = null;
		d.watching = null;
		if (room) deps.changed(room);
	}

	function subscribe(socket: Socket, room: Room, screen: boolean) {
		const d = socket.data as SocketData;
		// The socket may have dropped while we were waiting; counting it would leave a ghost online.
		if (socket.disconnected) return;
		if (d.code !== room.code || d.screen !== screen) {
			unsubscribe(socket);
			d.code = room.code;
			d.screen = screen;
			let set = audience.get(room.code);
			if (!set) audience.set(room.code, (set = new Set()));
			set.add(socket);
			const member = room.members.get(d.userId);
			if (member && !screen) member.connections++;
		}
		deps.changed(room);
	}

	/** Disconnects a removed member's other tabs from the room. */
	function detach(
		room: Room,
		userId: string,
		except: Socket | null,
		reason?: string,
	) {
		for (const s of audience.get(room.code) ?? []) {
			const d = s.data as SocketData;
			if (d.userId !== userId || d.screen) continue;
			audience.get(room.code)!.delete(s);
			d.code = null;
			if (s !== except) s.emit("left", reason);
		}
	}

	async function currentUser(socket: Socket): Promise<User> {
		const user = await store.userById((socket.data as SocketData).userId);
		if (!user) throw new RuleError("Please sign in again");
		return user;
	}

	/** The room this socket is taking part in (not merely showing on a screen). */
	function joined(socket: Socket): Room {
		const d = socket.data as SocketData;
		const room = d.code && !d.screen ? rooms.get(d.code) : undefined;
		if (!room || !room.members.has(d.userId))
			throw new RuleError("You are not in a room");
		return room;
	}

	/** Runs a command in the room's queue, then broadcasts the new state. */
	async function act(
		socket: Socket,
		fn: (room: Room, userId: string) => unknown,
	) {
		const room = joined(socket);
		await room.run(async () => {
			try {
				await fn(room, (socket.data as SocketData).userId);
			} finally {
				deps.changed(room);
			}
		});
	}

	const handlers: Record<
		string,
		(socket: Socket, p: Payload) => Promise<string | void>
	> = {
		async "room:create"(socket, p) {
			const user = await currentUser(socket);
			let code = shortCode(5);
			while (rooms.has(code)) code = shortCode(5);
			let room: Room;
			if (p.kind === "tournament") {
				const teams = int(p.teams);
				if (!TEAM_COUNTS.includes(teams))
					throw new RuleError("Choose 2, 4, 8, 16 or 32 teams");
				room = new TournamentRoom(code, user.id, deps, teams);
			} else {
				room = new NormalRoom(code, user.id, deps);
			}
			room.join(user, role(p.as));
			rooms.set(code, room);
			subscribe(socket, room, false);
			return code;
		},
		async "room:join"(socket, p) {
			const user = await currentUser(socket);
			const room = roomByCode(p.code);
			await room.run(() => {
				room.join(user, role(p.as));
				// A socket already subscribed before joining still has to be counted.
				unsubscribe(socket);
				subscribe(socket, room, false);
			});
			return room.code;
		},
		/** Reconnect: only succeeds for someone who already has a seat. */
		async "room:open"(socket, p) {
			const room = roomByCode(p.code);
			if (!room.members.has((socket.data as SocketData).userId))
				throw new RuleError("NOT_JOINED");
			subscribe(socket, room, false);
			return room.code;
		},
		async "room:screen"(socket, p) {
			const room = roomByCode(p.code);
			subscribe(socket, room, true);
			return room.code;
		},
		async "room:close"(socket) {
			unsubscribe(socket);
		},
		async "room:leave"(socket) {
			await act(socket, (r, userId) => {
				if (r.leave(userId)) detach(r, userId, socket);
			});
			unsubscribe(socket);
		},
		async "lobby:role"(socket, p) {
			const user = await currentUser(socket);
			await act(socket, (r) => r.setRole(user, role(p.role)));
		},
		"lobby:team": (socket, p) =>
			act(socket, (r, id) => r.setTeam(id, int(p.team))),
		async "lobby:kick"(socket, p) {
			const target = str(p.userId);
			await act(socket, (r, id) => {
				r.kick(id, target);
				detach(r, target, null, "The host removed you from the room");
			});
		},
		"match:start": (socket) => act(socket, (r, id) => r.start(id)),
		"match:continue": (socket) => act(socket, (r, id) => r.skipBreak(id)),
		"match:rematch": (socket) => act(socket, (r, id) => r.rematch(id)),
		"table:bid": (socket, p) =>
			act(socket, (r, id) => r.bid(id, int(p.q), int(p.f), int(p.seq))),
		"table:liar": (socket, p) =>
			act(socket, (r, id) => r.liar(id, int(p.seq))),
		async "table:watch"(socket, p) {
			const d = socket.data as SocketData;
			d.watching = p.tableId == null ? null : str(p.tableId, 12);
			push(socket);
		},
		"bet:place": (socket, p) =>
			act(socket, (r, id) =>
				r.placeBet(id, str(p.targetId), int(p.amount, 1)),
			),
		"gift:send": (socket, p) =>
			act(socket, async (r, id) => {
				const amount = int(p.amount, 1);
				const target = await r.gift(id, str(p.to), amount);
				const from = r.members.get(id)!.name;
				io.to(`user:${target.id}`).emit(
					"toast",
					`${from} sent you ${amount} coins`,
				);
			}),
	};

	io.use(async (socket, next) => {
		try {
			const token = (socket.handshake.auth as Payload).token;
			const user =
				typeof token === "string"
					? await store.userByToken(hashToken(token))
					: null;
			if (!user) return next(new Error("UNAUTHORIZED"));
			socket.data = {
				userId: user.id,
				code: null,
				screen: false,
				watching: null,
			} satisfies SocketData;
			next();
		} catch (e) {
			console.error(e);
			next(new Error("Server error"));
		}
	});

	io.on("connection", (socket) => {
		void socket.join(`user:${(socket.data as SocketData).userId}`);
		for (const [event, handler] of Object.entries(handlers)) {
			socket.on(event, async (payload: unknown, ack: unknown) => {
				const reply = (a: Ack) => typeof ack === "function" && ack(a);
				try {
					const code = await handler(
						socket,
						(payload ?? {}) as Payload,
					);
					reply(code ? { ok: true, code } : { ok: true });
				} catch (e) {
					if (!(e instanceof RuleError)) console.error(event, e);
					reply({
						ok: false,
						error:
							e instanceof RuleError
								? e.message
								: "Something went wrong",
					});
				}
			});
		}
		socket.on("disconnect", () => unsubscribe(socket));
	});

	// Forget rooms nobody has looked at for a while. Running matches play themselves out first.
	const sweeper = setInterval(() => {
		for (const [code, room] of rooms) {
			const idle =
				!audience.get(code)?.size &&
				Date.now() - room.touched > IDLE_MS;
			if (idle && (room.phase === "lobby" || room.phase === "finished")) {
				room.dispose();
				rooms.delete(code);
				audience.delete(code);
			}
		}
	}, 60_000);

	return {
		rooms,
		activeRoom(userId: string) {
			for (const room of rooms.values()) {
				if (room.phase !== "finished" && room.members.has(userId))
					return room.code;
			}
			return null;
		},
		close() {
			clearInterval(sweeper);
			for (const room of rooms.values()) room.dispose();
		},
	};
}
