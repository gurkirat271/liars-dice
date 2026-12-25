import type { RevealView } from "../shared/protocol.ts";
import type { Roll } from "../game/rules.ts";
import { RuleError } from "../game/rules.ts";
import {
	callLiar,
	nextHand,
	placeBid,
	timeoutMove,
	type CallOutcome,
	type TableState,
} from "../game/table.ts";

export interface TableContext {
	turnMs: number;
	revealMs: number;
	roll: Roll;
	/** Runs a timer callback inside the room's queue. */
	run(fn: () => Promise<void> | void): void;
	changed(): void;
	/** Called once the reveal has been shown; the room decides what happens next. */
	resolved(table: TableRunner, outcome: CallOutcome): Promise<void>;
}

/** Adds timers and stages around the pure table rules. */
export class TableRunner {
	readonly id: string;
	state: TableState;
	stage: "bidding" | "reveal" | "done" = "bidding";
	reveal: RevealView | null = null;
	turnSeq = 0;
	deadline = 0;
	winnerTeam: number | null = null;
	private timer: NodeJS.Timeout | undefined;
	private ctx: TableContext;

	constructor(id: string, state: TableState, ctx: TableContext) {
		this.id = id;
		this.state = state;
		this.ctx = ctx;
		this.armTurn();
	}

	private schedule(delay: number, fn: () => Promise<void> | void) {
		clearTimeout(this.timer);
		this.deadline = Date.now() + delay;
		const seq = ++this.turnSeq;
		this.timer = setTimeout(() => {
			this.ctx.run(async () => {
				// A move that beat the timer makes this callback stale.
				if (seq === this.turnSeq) await fn();
			});
		}, delay);
	}

	private armTurn() {
		this.stage = "bidding";
		this.schedule(this.ctx.turnMs, () => {
			const playerId = this.state.players[this.state.turn].id;
			const move = timeoutMove(this.state);
			if (move.type === "liar") this.call(playerId, true);
			else this.applyBid(playerId, move.q, move.f);
			this.ctx.changed();
		});
	}

	private guard(seq: number) {
		if (this.stage !== "bidding" || seq !== this.turnSeq)
			throw new RuleError("Too late, the turn has moved on");
	}

	private applyBid(playerId: string, q: number, f: number) {
		this.state = placeBid(this.state, playerId, q, f);
		this.armTurn();
	}

	private call(playerId: string, timedOut: boolean) {
		const { table, outcome } = callLiar(this.state, playerId);
		this.state = table;
		this.stage = "reveal";
		this.reveal = { ...outcome, timedOut };
		this.schedule(this.ctx.revealMs, async () => {
			// Broadcast even if saving the result failed, so nobody is left on a stale table.
			try {
				await this.ctx.resolved(this, outcome);
			} finally {
				this.ctx.changed();
			}
		});
	}

	bid(playerId: string, q: number, f: number, seq: number) {
		this.guard(seq);
		this.applyBid(playerId, q, f);
	}

	liar(playerId: string, seq: number) {
		this.guard(seq);
		this.call(playerId, false);
	}

	deal(loserId: string) {
		this.state = nextHand(this.state, loserId, this.ctx.roll);
		this.reveal = null;
		this.armTurn();
	}

	/** Stops play; the last reveal stays on screen. */
	finish(winnerTeam: number | null) {
		clearTimeout(this.timer);
		this.turnSeq++;
		this.stage = "done";
		this.winnerTeam = winnerTeam;
		this.deadline = 0;
	}

	dispose() {
		clearTimeout(this.timer);
		this.turnSeq++;
	}
}
