import type { Bid } from "../shared/protocol.ts";

/** Returns a die face from 1 to 6. Injected so tests can script the rolls. */
export type Roll = () => number;

export class RuleError extends Error {}

export function rollDice(n: number, roll: Roll): number[] {
	return Array.from({ length: n }, () => roll());
}

/** Fair integer in [0, n) made from two die rolls, for n up to 36. */
export function randomBelow(n: number, roll: Roll): number {
	for (;;) {
		const v = (roll() - 1) * 6 + (roll() - 1);
		// Reroll the uneven tail, otherwise some results would be likelier.
		if (v < 36 - (36 % n)) return v % n;
	}
}

/** A raise needs a higher quantity, or the same quantity with a higher face. */
export function isValidBid(
	prev: Pick<Bid, "q" | "f"> | null,
	q: number,
	f: number,
	totalDice: number,
): boolean {
	if (!Number.isInteger(q) || !Number.isInteger(f)) return false;
	if (q < 1 || q > totalDice || f < 1 || f > 6) return false;
	if (!prev) return true;
	return q > prev.q || (q === prev.q && f > prev.f);
}

/** Smallest legal bid, or null when nothing higher exists (only "Liar!" is left). */
export function minimumBid(
	prev: Pick<Bid, "q" | "f"> | null,
	totalDice: number,
): { q: number; f: number } | null {
	if (!prev) return { q: 1, f: 1 };
	if (prev.f < 6) return { q: prev.q, f: prev.f + 1 };
	return prev.q < totalDice ? { q: prev.q + 1, f: 1 } : null;
}

/** No wild numbers: only dice showing exactly `face` count. */
export function countFace(hands: number[][], face: number): number {
	return hands.reduce(
		(sum, hand) => sum + hand.filter((d) => d === face).length,
		0,
	);
}
