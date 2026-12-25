import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { createApp } from "../../src/app.ts";
import { minimumBid } from "../../src/game/rules.ts";
import type { Ack, RoomView } from "../../src/shared/protocol.ts";
import { MemoryStore } from "../../src/store/memory.ts";
import type { Store } from "../../src/store/types.ts";

export async function startServer(
	overrides: { turnMs?: number; revealMs?: number; breakMs?: number } = {},
	store: Store = new MemoryStore(),
) {
	const config = {
		port: 0,
		mongoUri: "",
		turnMs: 2000,
		revealMs: 15,
		breakMs: 150,
		...overrides,
	};
	const app = createApp(store, config);
	await new Promise<void>((done) => app.server.listen(0, done));
	const url = `http://localhost:${(app.server.address() as AddressInfo).port}`;
	const bots: Bot[] = [];

	return {
		url,
		store,
		async bot(name: string) {
			const res = await fetch(`${url}/api/signup`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: name, password: "secret123" }),
			});
			const { token, me } = (await res.json()) as {
				token: string;
				me: { id: string; publicId: string };
			};
			const bot = new Bot(url, token, me.id, me.publicId, name);
			bots.push(bot);
			await bot.connect();
			return bot;
		},
		async close() {
			bots.forEach((b) => b.disconnect());
			await app.close();
		},
	};
}

/**
 * Every place a snapshot holds a list of numbers, other than team lists. Before a reveal the
 * only one allowed is the viewer's own hand.
 */
export function numberLists(value: unknown, path = ""): string[] {
	if (Array.isArray(value)) {
		if (value.length && value.every((v) => typeof v === "number"))
			return path.endsWith(".teams") ? [] : [path];
		return value.flatMap((v) => numberLists(v, path));
	}
	if (value && typeof value === "object") {
		return Object.entries(value).flatMap(([k, v]) =>
			numberLists(v, `${path}.${k}`),
		);
	}
	return [];
}

/** A scripted client. With `play()` it bids the minimum and calls once the bid looks too high. */
export class Bot {
	socket!: Socket;
	state: RoomView | null = null;
	coins = 1000;
	private acted = -1;
	private auto = false;
	private listeners = new Set<() => void>();
	private url: string;
	private token: string;
	readonly id: string;
	readonly publicId: string;
	readonly name: string;
	/** Every payload this client was ever sent, for leak checks. */
	readonly seen: RoomView[] = [];

	constructor(
		url: string,
		token: string,
		id: string,
		publicId: string,
		name: string,
	) {
		this.url = url;
		this.token = token;
		this.id = id;
		this.publicId = publicId;
		this.name = name;
	}

	async connect() {
		this.socket = io(this.url, {
			auth: { token: this.token },
			transports: ["websocket"],
			forceNew: true,
		});
		this.socket.on("state", (s: RoomView) => {
			this.state = s;
			this.seen.push(s);
			this.listeners.forEach((l) => l());
			this.move();
		});
		this.socket.on("coins", (c: number) => {
			this.coins = c;
			this.listeners.forEach((l) => l());
		});
		await new Promise<void>((done, fail) => {
			this.socket.once("connect", done);
			this.socket.once("connect_error", fail);
		});
	}

	disconnect() {
		this.socket.disconnect();
	}

	send(event: string, payload: object = {}): Promise<Ack> {
		return this.socket.timeout(5000).emitWithAck(event, payload);
	}

	async ok(event: string, payload: object = {}) {
		const ack = await this.send(event, payload);
		if (!ack.ok) throw new Error(`${this.name} ${event}: ${ack.error}`);
		return ack.code!;
	}

	play(on = true) {
		this.auto = on;
		this.move();
	}

	private move() {
		const s = this.state;
		const t = s?.table;
		if (
			!this.auto ||
			!s ||
			s.phase !== "playing" ||
			!t ||
			t.stage !== "bidding"
		)
			return;
		if (t.turnId !== this.id || this.acted === t.turnSeq) return;
		this.acted = t.turnSeq;
		const next = minimumBid(t.bid, t.totalDice);
		if (!next || (t.bid && t.bid.q >= t.totalDice / 4))
			void this.send("table:liar", { seq: t.turnSeq });
		else void this.send("table:bid", { ...next, seq: t.turnSeq });
	}

	until(
		check: (s: RoomView) => boolean,
		timeout = 30_000,
	): Promise<RoomView> {
		return new Promise((done, fail) => {
			const test = () => {
				if (!this.state || !check(this.state)) return false;
				clearTimeout(timer);
				this.listeners.delete(listener);
				done(this.state);
				return true;
			};
			const listener = () => void test();
			const timer = setTimeout(() => {
				this.listeners.delete(listener);
				fail(
					new Error(
						`${this.name} timed out waiting; phase=${this.state?.phase}`,
					),
				);
			}, timeout);
			this.listeners.add(listener);
			test();
		});
	}
}
