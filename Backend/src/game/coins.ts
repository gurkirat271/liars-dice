export const STARTING_COINS = 1000;
export const ENTRY_FEE = 200;
export const TOURNAMENT_PRIZE = 10_000;

export interface Payout {
	userId: string;
	amount: number;
}
export interface Bet {
	bettorId: string;
	targetId: string;
	amount: number;
}

/** Whole coins only; any remainder goes one coin at a time to the first ids. */
export function splitEvenly(amount: number, ids: string[]): Payout[] {
	const base = Math.floor(amount / ids.length);
	const extra = amount - base * ids.length;
	return ids.map((userId, i) => ({
		userId,
		amount: base + (i < extra ? 1 : 0),
	}));
}

/**
 * Stakes are already taken. A correct bettor gets twice the stake back and the backed side
 * gets a bonus equal to the stakes on it. Wrong stakes are lost.
 */
export function betPayouts(
	bets: Bet[],
	winnerId: string,
	winnerMembers: string[],
): Payout[] {
	const won = bets.filter((b) => b.targetId === winnerId);
	const bonus = won.reduce((n, b) => n + b.amount, 0);
	return [
		...won.map((b) => ({ userId: b.bettorId, amount: b.amount * 2 })),
		...(bonus > 0 ? splitEvenly(bonus, winnerMembers) : []),
	];
}
