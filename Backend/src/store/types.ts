import type { Payout } from "../game/coins.ts";

export interface User {
	id: string;
	username: string;
	publicId: string;
	passwordHash: string;
	coins: number;
}

/**
 * Persistence. Every coin change is a single conditional update so balances never go below zero.
 * Coins taken for a running match are recorded as "holds", so they can be refunded if the
 * server restarts before the match is settled.
 */
export interface Store {
	/** Returns null when the username is taken (case-insensitive). */
	createUser(user: User): Promise<User | null>;
	userById(id: string): Promise<User | null>;
	userByName(username: string): Promise<User | null>;
	userByToken(tokenHash: string): Promise<User | null>;
	addSession(userId: string, tokenHash: string): Promise<void>;
	removeSession(tokenHash: string): Promise<void>;

	/** False when either side does not exist or the sender cannot afford it. */
	transfer(fromId: string, toId: string, amount: number): Promise<boolean>;

	openMatch(matchId: string): Promise<void>;
	/** Takes coins into the match. False when the user cannot afford it. */
	hold(matchId: string, userId: string, amount: number): Promise<boolean>;
	/** Pays out and records the result. Works once per match; later calls return false. */
	settle(
		matchId: string,
		payouts: Payout[],
		result: object,
	): Promise<boolean>;
	/** Gives back every hold of one unsettled match. */
	refund(matchId: string): Promise<void>;
	/** Run at startup. Returns how many unfinished matches were refunded. */
	refundOpenMatches(): Promise<number>;
	close(): Promise<void>;
}
