import { ENTRY_FEE, type Payout } from "../game/coins.ts";
import {
	MAX_PLAYERS,
	MIN_PLAYERS,
	eliminate,
	startProgress,
	type Progress,
} from "../game/match.ts";
import { RuleError, randomBelow } from "../game/rules.ts";
import { newTable, nextTurn, type CallOutcome } from "../game/table.ts";
import type { User } from "../store/types.ts";
import { Room } from "./room.ts";
import { TableRunner } from "./table-runner.ts";

const DICE = 5;
const TABLE = "main";

export class NormalRoom extends Room {
	readonly kind = "normal";
	readonly teamCount = 0;
	private seats: string[] = [];
	private progress: Progress | null = null;
	private outRound = new Map<string, number>();
	private starterId = "";

	protected teamForNewPlayer() {
		return null;
	}

	protected canBePlayer(user: User) {
		if (this.players().length >= MAX_PLAYERS)
			throw new RuleError(`The table is full (${MAX_PLAYERS} players)`);
		if (user.coins < ENTRY_FEE)
			throw new RuleError(`Playing costs ${ENTRY_FEE} coins`);
	}

	protected async begin() {
		const players = this.players();
		if (players.length < MIN_PLAYERS)
			throw new RuleError(`At least ${MIN_PLAYERS} players are needed`);
		const { store } = this.deps;
		await store.openMatch(this.matchId);
		try {
			for (const p of players) {
				if (!(await store.hold(this.matchId, p.id, ENTRY_FEE))) {
					throw new RuleError(
						`${p.name} does not have ${ENTRY_FEE} coins`,
					);
				}
			}
		} catch (e) {
			// Whatever went wrong, nobody pays for a match that did not start.
			await store.refund(this.matchId);
			this.deps.coinsChanged(players.map((p) => p.id));
			throw e;
		}
		this.deps.coinsChanged(players.map((p) => p.id));
		this.seats = players.map((p) => p.id);
		this.pot = ENTRY_FEE * players.length;
		this.progress = startProgress(players.length);
		this.totalRounds = this.progress.plan.length;
		this.roundNo = 1;
		this.outRound.clear();
		this.starterId =
			this.seats[randomBelow(this.seats.length, this.deps.roll)];
		await this.openFirstRound();
	}

	private alive(): string[] {
		return this.seats.filter((id) => !this.outRound.has(id));
	}

	protected async beginRound() {
		const ids = this.alive();
		this.phase = "playing";
		this.roundNo = this.progress!.round + 1;
		this.tables.get(TABLE)?.dispose();
		const state = newTable(
			"solo",
			ids.map((id, i) => ({ id, team: i })),
			DICE,
			this.deps.roll,
			Math.max(0, ids.indexOf(this.starterId)),
		);
		this.tables.set(
			TABLE,
			new TableRunner(TABLE, state, this.tableContext()),
		);
	}

	protected async onResolved(table: TableRunner, outcome: CallOutcome) {
		const loser = table.state.players.findIndex(
			(p) => p.id === outcome.loserId,
		);
		if (table.state.players[loser].dice > 0)
			return table.deal(outcome.loserId);

		const step = eliminate(this.progress!, outcome.loserId);
		this.progress = step.progress;
		this.outRound.set(outcome.loserId, this.roundNo);
		if (step.matchOver) return this.finish(table);
		if (!step.roundOver) return table.deal(outcome.loserId);

		this.starterId = table.state.players[nextTurn(table.state, loser)].id;
		table.finish(null);
		this.intermission();
	}

	private async finish(table: TableRunner) {
		const [winnerId] = this.alive();
		table.finish(null);
		const name = (id: string) => this.members.get(id)?.name ?? "?";
		const out = [...this.progress!.eliminated].reverse();
		const prize: Payout[] = [{ userId: winnerId, amount: this.pot }];
		await this.settle(winnerId, [winnerId], prize, {
			winnerName: name(winnerId),
			prize: this.pot,
			positions: [
				{ place: 1, name: name(winnerId), detail: "Winner" },
				...out.map((id, i) => ({
					place: i + 2,
					name: name(id),
					detail: `Out in round ${this.outRound.get(id)}`,
				})),
			],
		});
	}

	protected isOut(userId: string) {
		return this.outRound.has(userId);
	}

	protected betOptions() {
		const ids = this.phase === "lobby" ? [] : this.alive();
		return ids.map((id) => ({
			id,
			name: this.members.get(id)?.name ?? "?",
		}));
	}

	protected myTableId(userId: string) {
		return this.tables.has(TABLE) && this.seats.includes(userId)
			? TABLE
			: null;
	}

	protected bracketView() {
		return null;
	}

	override rematch(userId: string) {
		super.rematch(userId);
		this.seats = [];
		this.progress = null;
		this.outRound.clear();
	}
}
