/** Single-elimination bracket. Teams are numbered from 0. */
export const TEAM_COUNTS = [2, 4, 8, 16, 32];
export const TEAM_MIN = 2;
export const TEAM_MAX = 4;

export interface BracketMatch {
	id: string;
	teams: [number | null, number | null];
	winner: number | null;
}
export type Bracket = BracketMatch[][];

/** `order` is the (already shuffled) list of teams; neighbours meet in round one. */
export function makeBracket(order: number[]): Bracket {
	if (!TEAM_COUNTS.includes(order.length))
		throw new Error("Team count must be 2, 4, 8, 16 or 32");
	const rounds: Bracket = [];
	for (let size = order.length / 2, r = 0; size >= 1; size /= 2, r++) {
		rounds.push(
			Array.from({ length: size }, (_, i) => ({
				id: `r${r}m${i}`,
				teams:
					r === 0 ? [order[2 * i], order[2 * i + 1]] : [null, null],
				winner: null,
			})),
		);
	}
	return rounds;
}

/** Records a winner and moves them into the next round. */
export function advance(
	bracket: Bracket,
	matchId: string,
	winner: number,
): Bracket {
	const copy: Bracket = bracket.map((r) =>
		r.map((m) => ({ ...m, teams: [...m.teams] as BracketMatch["teams"] })),
	);
	for (let r = 0; r < copy.length; r++) {
		const i = copy[r].findIndex((m) => m.id === matchId);
		if (i < 0) continue;
		const match = copy[r][i];
		if (!match.teams.includes(winner))
			throw new Error("That team is not in this match");
		match.winner = winner;
		const next = copy[r + 1]?.[Math.floor(i / 2)];
		if (next) next.teams[i % 2] = winner;
		return copy;
	}
	throw new Error("Unknown match");
}

export function roundDone(bracket: Bracket, round: number): boolean {
	return bracket[round].every((m) => m.winner !== null);
}
