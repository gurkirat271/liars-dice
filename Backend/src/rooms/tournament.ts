import {
	TEAM_MAX,
	TEAM_MIN,
	advance,
	makeBracket,
	roundDone,
	type Bracket,
	type BracketMatch,
} from "../game/bracket.ts";
import { TOURNAMENT_PRIZE, splitEvenly } from "../game/coins.ts";
import { RuleError, randomBelow } from "../game/rules.ts";
import { newTable, teamsAlive, type CallOutcome } from "../game/table.ts";
import type { User } from "../store/types.ts";
import { Room, type RoomDeps } from "./room.ts";
import { TableRunner } from "./table-runner.ts";

const DICE = 3;
const teamName = (team: number) => `Team ${team + 1}`;

export class TournamentRoom extends Room {
	readonly kind = "tournament";
	readonly teamCount: number;
	private bracket: Bracket | null = null;
	private roster: string[][] = [];
	private knockedOut = new Set<number>();
	private round = 0;

	constructor(
		code: string,
		hostId: string,
		deps: RoomDeps,
		teamCount: number,
	) {
		super(code, hostId, deps);
		this.teamCount = teamCount;
	}

	private teamSize(team: number) {
		return this.players().filter((m) => m.team === team).length;
	}

	/** New players go to the emptiest team. */
	protected teamForNewPlayer() {
		const sizes = Array.from({ length: this.teamCount }, (_, i) =>
			this.teamSize(i),
		);
		const smallest = Math.min(...sizes);
		return smallest < TEAM_MAX ? sizes.indexOf(smallest) : null;
	}

	protected canBePlayer(_user: User) {
		if (this.players().length >= this.teamCount * TEAM_MAX)
			throw new RuleError("Every team is full");
	}

	override setTeam(userId: string, team: number) {
		if (this.phase !== "lobby")
			throw new RuleError("The match has already started");
		const m = this.members.get(userId);
		if (!m || m.role !== "player")
			throw new RuleError("Switch to player first");
		if (!Number.isInteger(team) || team < 0 || team >= this.teamCount)
			throw new RuleError("No such team");
		if (m.team !== team && this.teamSize(team) >= TEAM_MAX)
			throw new RuleError("That team is full");
		m.team = team;
	}

	protected async begin() {
		for (let t = 0; t < this.teamCount; t++) {
			if (this.teamSize(t) < TEAM_MIN) {
				throw new RuleError(
					`Every team needs ${TEAM_MIN}-${TEAM_MAX} players (${teamName(t)} is short)`,
				);
			}
		}
		await this.deps.store.openMatch(this.matchId);
		this.roster = Array.from({ length: this.teamCount }, (_, t) =>
			this.players()
				.filter((m) => m.team === t)
				.map((m) => m.id),
		);
		const order = Array.from({ length: this.teamCount }, (_, i) => i);
		for (let i = order.length - 1; i > 0; i--) {
			const j = randomBelow(i + 1, this.deps.roll);
			[order[i], order[j]] = [order[j], order[i]];
		}
		this.bracket = makeBracket(order);
		this.totalRounds = this.bracket.length;
		this.round = 0;
		this.roundNo = 1;
		this.pot = TOURNAMENT_PRIZE;
		this.knockedOut.clear();
		await this.openFirstRound();
	}

	protected async beginRound() {
		this.phase = "playing";
		this.roundNo = this.round + 1;
		for (const t of this.tables.values()) t.dispose();
		this.tables.clear();
		for (const match of this.bracket![this.round]) {
			const teams = match.teams as [number, number];
			const entries = teams.flatMap((team) =>
				this.roster[team].map((id) => ({ id, team })),
			);
			// Coin toss for which team opens.
			const starter =
				this.deps.roll() % 2 ? 0 : this.roster[teams[0]].length;
			const state = newTable(
				"teams",
				entries,
				DICE,
				this.deps.roll,
				starter,
			);
			this.tables.set(
				match.id,
				new TableRunner(match.id, state, this.tableContext()),
			);
		}
	}

	protected async onResolved(table: TableRunner, outcome: CallOutcome) {
		const alive = teamsAlive(table.state);
		if (alive.length > 1) return table.deal(outcome.loserId);

		const [winner] = alive;
		const match = this.bracket![this.round].find((m) => m.id === table.id)!;
		this.knockedOut.add(match.teams.find((t) => t !== winner)!);
		this.bracket = advance(this.bracket!, table.id, winner);
		table.finish(winner);

		if (!roundDone(this.bracket, this.round)) return;
		if (this.round === this.bracket.length - 1) return this.finish(winner);
		this.round++;
		this.intermission();
	}

	private async finish(winner: number) {
		const members = this.roster[winner];
		const names = (team: number) =>
			this.roster[team]
				.map((id) => this.members.get(id)?.name ?? "?")
				.join(", ");
		const bracket = this.bracket!;
		const positions = [
			{ place: 1, name: teamName(winner), detail: names(winner) },
		];
		for (let r = bracket.length - 1; r >= 0; r--) {
			for (const m of bracket[r]) {
				const loser = m.teams.find((t) => t !== m.winner)!;
				positions.push({
					place: 2 ** (bracket.length - 1 - r) + 1,
					name: teamName(loser),
					detail: names(loser),
				});
			}
		}
		await this.settle(
			String(winner),
			members,
			splitEvenly(TOURNAMENT_PRIZE, members),
			{
				winnerName: teamName(winner),
				prize: TOURNAMENT_PRIZE,
				positions,
			},
		);
	}

	private teamOf(userId: string): number {
		return this.roster.findIndex((ids) => ids.includes(userId));
	}

	protected isOut(userId: string) {
		return this.knockedOut.has(this.teamOf(userId));
	}

	protected betOptions() {
		if (this.phase === "lobby") return [];
		return this.roster
			.map((_, team) => team)
			.filter((team) => !this.knockedOut.has(team))
			.map((team) => ({ id: String(team), name: teamName(team) }));
	}

	protected myTableId(userId: string): string | null {
		const team = this.teamOf(userId);
		if (team < 0 || !this.bracket) return null;
		// The latest match this team appears in that has a table.
		let found: string | null = null;
		for (const match of this.bracket.flat() as BracketMatch[]) {
			if (match.teams.includes(team) && this.tables.has(match.id))
				found = match.id;
		}
		return found;
	}

	protected bracketView() {
		return (
			this.bracket?.map((r) =>
				r.map((m) => ({
					...m,
					live:
						this.tables.get(m.id)?.stage !== "done" &&
						this.tables.has(m.id),
				})),
			) ?? null
		);
	}

	override rematch(userId: string) {
		super.rematch(userId);
		this.bracket = null;
		this.roster = [];
		this.knockedOut.clear();
	}
}
