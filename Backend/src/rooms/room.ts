import { randomUUID } from "node:crypto";
import type { Config } from "../config.ts";
import { betPayouts, type Payout } from "../game/coins.ts";
import { RuleError, type Roll } from "../game/rules.ts";
import { totalDice, type CallOutcome } from "../game/table.ts";
import type {
	BracketMatchView,
	MatchKind,
	Phase,
	ResultView,
	Role,
	RoomView,
	TableView,
} from "../shared/protocol.ts";
import type { Store, User } from "../store/types.ts";
import type { TableContext, TableRunner } from "./table-runner.ts";

export interface Member {
	id: string;
	name: string;
	publicId: string;
	role: Role;
	team: number | null;
	connections: number;
}

export interface PlacedBet {
	bettorId: string;
	bettorName: string;
	targetId: string;
	targetName: string;
	amount: number;
}

export interface RoomDeps {
	store: Store;
	config: Config;
	roll: Roll;
	changed(room: Room): void;
	coinsChanged(userIds: string[]): void;
}

const MAX_MEMBERS = 200;

export abstract class Room {
	abstract readonly kind: MatchKind;
	readonly code: string;
	hostId: string;
	phase: Phase = "lobby";
	members = new Map<string, Member>();
	tables = new Map<string, TableRunner>();
	bets = new Map<string, PlacedBet>();
	results: ResultView | null = null;
	matchId = "";
	pot = 0;
	roundNo = 0;
	totalRounds = 0;
	touched = Date.now();
	protected deps: RoomDeps;
	private queue: Promise<unknown> = Promise.resolve();
	private breakTimer: NodeJS.Timeout | undefined;
	private breakEnds = 0;

	constructor(code: string, hostId: string, deps: RoomDeps) {
		this.code = code;
		this.hostId = hostId;
		this.deps = deps;
	}

	/** Serialises everything that touches this room, so async coin moves cannot interleave. */
	run<T>(fn: () => Promise<T> | T): Promise<T> {
		const result = this.queue.then(fn);
		this.queue = result.catch(() => {});
		this.touched = Date.now();
		return result;
	}

	protected tableContext(): TableContext {
		return {
			turnMs: this.deps.config.turnMs,
			revealMs: this.deps.config.revealMs,
			roll: this.deps.roll,
			run: (fn) =>
				void this.run(fn).catch((e) =>
					console.error(`room ${this.code}:`, e),
				),
			changed: () => this.deps.changed(this),
			resolved: (table, outcome) => this.onResolved(table, outcome),
		};
	}

	// ---- implemented per match kind ----
	protected abstract teamForNewPlayer(): number | null;
	protected abstract canBePlayer(user: User): void;
	protected abstract begin(): Promise<void>;
	protected abstract beginRound(): Promise<void>;
	protected abstract onResolved(
		table: TableRunner,
		outcome: CallOutcome,
	): Promise<void>;
	protected abstract betOptions(): { id: string; name: string }[];
	protected abstract isOut(userId: string): boolean;
	protected abstract myTableId(userId: string): string | null;
	protected abstract bracketView(): BracketMatchView[][] | null;
	abstract readonly teamCount: number;

	// ---- membership ----
	join(user: User, wanted: Role) {
		if (this.members.has(user.id)) return;
		if (this.members.size >= MAX_MEMBERS)
			throw new RuleError("This room is full");
		const member: Member = {
			id: user.id,
			name: user.username,
			publicId: user.publicId,
			role: "watcher",
			team: null,
			connections: 0,
		};
		if (wanted === "player" && this.phase === "lobby") {
			try {
				this.canBePlayer(user);
				member.role = "player";
				member.team = this.teamForNewPlayer();
			} catch (e) {
				// Full table or not enough coins: join as a watcher instead.
				if (!(e instanceof RuleError)) throw e;
			}
		}
		this.members.set(user.id, member);
		// Everyone had left: the newcomer takes over as host.
		if (!this.members.has(this.hostId)) this.hostId = user.id;
	}

	private member(userId: string): Member {
		const m = this.members.get(userId);
		if (!m) throw new RuleError("You are not in this room");
		return m;
	}

	private requireHost(userId: string) {
		if (userId !== this.hostId)
			throw new RuleError("Only the host can do that");
	}

	private requireLobby() {
		if (this.phase !== "lobby")
			throw new RuleError("The match has already started");
	}

	/** True when the member was removed. A seated player keeps their seat during a match. */
	leave(userId: string): boolean {
		const m = this.member(userId);
		const seated =
			m.role === "player" &&
			(this.phase === "playing" || this.phase === "intermission");
		if (seated) return false;
		this.members.delete(userId);
		if (this.hostId === userId) {
			const next =
				[...this.members.values()].find((x) => x.connections > 0) ??
				this.members.values().next().value;
			if (next) this.hostId = next.id;
		}
		return true;
	}

	setRole(user: User, role: Role) {
		this.requireLobby();
		const m = this.member(user.id);
		if (m.role === role) return;
		if (role === "player") {
			this.canBePlayer(user);
			m.team = this.teamForNewPlayer();
			m.role = "player";
		} else {
			m.role = "watcher";
			m.team = null;
		}
	}

	setTeam(_userId: string, _team: number) {
		throw new RuleError("This match has no teams");
	}

	kick(hostId: string, userId: string) {
		this.requireHost(hostId);
		this.requireLobby();
		if (hostId === userId)
			throw new RuleError("You cannot remove yourself");
		this.member(userId);
		this.members.delete(userId);
	}

	protected players(): Member[] {
		return [...this.members.values()].filter((m) => m.role === "player");
	}

	// ---- match flow ----
	async start(userId: string) {
		this.requireHost(userId);
		this.requireLobby();
		const offline = this.players().filter((m) => m.connections === 0);
		if (offline.length) {
			throw new RuleError(
				`Offline: ${offline.map((m) => m.name).join(", ")}. Wait for them or remove them.`,
			);
		}
		this.matchId = randomUUID();
		await this.begin();
	}

	/** Before the first hand only worth pausing if someone could bet. */
	protected async openFirstRound() {
		if (
			[...this.members.values()].some(
				(m) => m.role === "watcher" && m.connections > 0,
			)
		)
			this.intermission();
		else await this.beginRound();
	}

	protected intermission() {
		this.phase = "intermission";
		clearTimeout(this.breakTimer);
		this.breakEnds = Date.now() + this.deps.config.breakMs;
		this.breakTimer = setTimeout(() => {
			void this.run(async () => {
				if (this.phase !== "intermission") return;
				await this.beginRound();
				this.deps.changed(this);
			}).catch((e) => console.error(`room ${this.code}:`, e));
		}, this.deps.config.breakMs);
	}

	async skipBreak(userId: string) {
		this.requireHost(userId);
		if (this.phase !== "intermission")
			throw new RuleError("There is no break to skip");
		clearTimeout(this.breakTimer);
		await this.beginRound();
	}

	rematch(userId: string) {
		this.requireHost(userId);
		if (this.phase !== "finished")
			throw new RuleError("The match is still running");
		this.dispose();
		this.phase = "lobby";
		this.bets.clear();
		this.results = null;
		this.pot = 0;
		this.roundNo = 0;
		this.totalRounds = 0;
		for (const m of [...this.members.values()]) {
			if (m.connections === 0 && m.id !== this.hostId)
				this.members.delete(m.id);
		}
	}

	dispose() {
		clearTimeout(this.breakTimer);
		for (const t of this.tables.values()) t.dispose();
		this.tables.clear();
	}

	/** Marks the match finished, pays everyone and records the result. */
	protected async settle(
		winnerId: string,
		winnerMembers: string[],
		prize: Payout[],
		results: Omit<ResultView, "bets" | "shares">,
	) {
		const bets = [...this.bets.values()];
		this.phase = "finished";
		this.results = {
			...results,
			shares: prize.map((p) => ({
				name: this.members.get(p.userId)?.name ?? "?",
				amount: p.amount,
			})),
			bets: bets.map((b) => ({
				bettorName: b.bettorName,
				targetName: b.targetName,
				amount: b.amount,
				won: b.targetId === winnerId,
			})),
		};
		const payouts = [
			...prize,
			...betPayouts(bets, winnerId, winnerMembers),
		];
		await this.deps.store.settle(this.matchId, payouts, {
			matchId: this.matchId,
			code: this.code,
			kind: this.kind,
			winnerMembers,
			results: this.results,
		});
		this.deps.coinsChanged(payouts.map((p) => p.userId));
	}

	// ---- play ----
	private tableFor(userId: string): TableRunner {
		const id = this.phase === "playing" ? this.myTableId(userId) : null;
		const table = id ? this.tables.get(id) : undefined;
		if (!table) throw new RuleError("You are not playing right now");
		return table;
	}

	bid(userId: string, q: number, f: number, seq: number) {
		this.tableFor(userId).bid(userId, q, f, seq);
	}

	liar(userId: string, seq: number) {
		this.tableFor(userId).liar(userId, seq);
	}

	// ---- coins ----
	private canBet(userId: string): boolean {
		const m = this.members.get(userId);
		if (!m || this.phase !== "intermission" || this.bets.has(userId))
			return false;
		return m.role === "watcher" || this.isOut(userId);
	}

	async placeBet(userId: string, targetId: string, amount: number) {
		const m = this.member(userId);
		if (this.bets.has(userId))
			throw new RuleError("You already placed your bet for this match");
		if (!this.canBet(userId))
			throw new RuleError(
				"Only watchers and knocked-out players can bet, between rounds",
			);
		const target = this.betOptions().find((t) => t.id === targetId);
		if (!target) throw new RuleError("You cannot bet on that");
		if (!(await this.deps.store.hold(this.matchId, userId, amount)))
			throw new RuleError("Not enough coins");
		this.bets.set(userId, {
			bettorId: userId,
			bettorName: m.name,
			targetId,
			targetName: target.name,
			amount,
		});
		this.deps.coinsChanged([userId]);
	}

	async gift(userId: string, to: string, amount: number) {
		this.member(userId);
		if (this.phase === "playing")
			throw new RuleError("Gifts open between rounds");
		const wanted = to.trim().toLowerCase();
		const target = [...this.members.values()].find(
			(m) =>
				m.publicId.toLowerCase() === wanted ||
				m.name.toLowerCase() === wanted,
		);
		if (!target)
			throw new RuleError(
				"Nobody in this room has that username or player ID",
			);
		if (target.id === userId)
			throw new RuleError("You cannot gift yourself");
		if (!(await this.deps.store.transfer(userId, target.id, amount)))
			throw new RuleError("Not enough coins");
		this.deps.coinsChanged([userId, target.id]);
		return target;
	}

	// ---- views ----
	private tableView(table: TableRunner, viewerId: string | null): TableView {
		const s = table.state;
		const me = s.players.find((p) => p.id === viewerId);
		return {
			id: table.id,
			stage: table.stage,
			teams: [...new Set(s.players.map((p) => p.team))],
			seats: s.players.map((p) => ({
				id: p.id,
				name: this.members.get(p.id)?.name ?? "?",
				team: p.team,
				diceCount: p.dice,
				online: (this.members.get(p.id)?.connections ?? 0) > 0,
			})),
			turnId: s.players[s.turn].id,
			turnSeq: table.turnSeq,
			msLeft: Math.max(0, table.deadline - Date.now()),
			turnMs: this.deps.config.turnMs,
			handNo: s.handNo,
			bid: s.bid,
			history: s.history,
			totalDice: table.reveal
				? Object.values(table.reveal.dice).flat().length
				: totalDice(s),
			reveal: table.reveal,
			winnerTeam: table.winnerTeam,
			// The only place dice leave the server before a reveal: the viewer's own hand.
			yourDice: me ? me.hand : null,
		};
	}

	/** Everything one viewer may see. `viewerId` is null for the big screen. */
	view(viewerId: string | null, watching: string | null): RoomView {
		const myTableId = viewerId ? this.myTableId(viewerId) : null;
		const table =
			(watching ? this.tables.get(watching) : undefined) ??
			(myTableId ? this.tables.get(myTableId) : undefined) ??
			this.tables.values().next().value;
		const mine =
			this.phase === "playing" && myTableId
				? this.tables.get(myTableId)
				: undefined;
		const bet = viewerId ? this.bets.get(viewerId) : undefined;
		return {
			code: this.code,
			kind: this.kind,
			phase: this.phase,
			youId: viewerId,
			hostId: this.hostId,
			teamCount: this.teamCount,
			members: [...this.members.values()].map((m) => ({
				id: m.id,
				name: m.name,
				publicId: m.publicId,
				role: m.role,
				team: m.team,
				online: m.connections > 0,
				isHost: m.id === this.hostId,
				out:
					this.phase !== "lobby" &&
					m.role === "player" &&
					this.isOut(m.id),
			})),
			pot: this.pot,
			roundNo: this.roundNo,
			totalRounds: this.totalRounds,
			msLeft:
				this.phase === "intermission"
					? Math.max(0, this.breakEnds - Date.now())
					: 0,
			myTableId,
			yourTurn:
				mine?.stage === "bidding" &&
				mine.state.players[mine.state.turn].id === viewerId,
			table: table ? this.tableView(table, viewerId) : null,
			bracket: this.bracketView(),
			yourBet: bet
				? {
						targetId: bet.targetId,
						targetName: bet.targetName,
						amount: bet.amount,
					}
				: null,
			canBet: viewerId ? this.canBet(viewerId) : false,
			betTargets: this.phase === "intermission" ? this.betOptions() : [],
			results: this.results,
		};
	}
}
