import type { Payout } from "../game/coins.ts";
import type { Store, User } from "./types.ts";

/** Used for local development and tests when MONGODB_URI is not set. Lost on restart. */
export class MemoryStore implements Store {
	private users = new Map<string, User>();
	private sessions = new Map<string, string>();
	private matches = new Map<string, Payout[]>();
	readonly results: object[] = [];

	async createUser(user: User) {
		if (await this.userByName(user.username)) return null;
		this.users.set(user.id, { ...user });
		return { ...user };
	}
	async userById(id: string) {
		const u = this.users.get(id);
		return u ? { ...u } : null;
	}
	async userByName(username: string) {
		const lower = username.toLowerCase();
		const u = [...this.users.values()].find(
			(x) => x.username.toLowerCase() === lower,
		);
		return u ? { ...u } : null;
	}
	async userByToken(tokenHash: string) {
		const id = this.sessions.get(tokenHash);
		return id ? this.userById(id) : null;
	}
	async addSession(userId: string, tokenHash: string) {
		this.sessions.set(tokenHash, userId);
	}
	async removeSession(tokenHash: string) {
		this.sessions.delete(tokenHash);
	}
	private debit(userId: string, amount: number) {
		const u = this.users.get(userId);
		if (!u || u.coins < amount) return false;
		u.coins -= amount;
		return true;
	}
	private credit(userId: string, amount: number) {
		const u = this.users.get(userId);
		if (u) u.coins += amount;
	}
	async transfer(fromId: string, toId: string, amount: number) {
		if (!this.users.has(toId) || !this.debit(fromId, amount)) return false;
		this.credit(toId, amount);
		return true;
	}
	async openMatch(matchId: string) {
		this.matches.set(matchId, []);
	}
	async hold(matchId: string, userId: string, amount: number) {
		const holds = this.matches.get(matchId);
		if (!holds || !this.debit(userId, amount)) return false;
		holds.push({ userId, amount });
		return true;
	}
	async settle(matchId: string, payouts: Payout[], result: object) {
		if (!this.matches.delete(matchId)) return false;
		for (const p of payouts) this.credit(p.userId, p.amount);
		this.results.push(result);
		return true;
	}
	async refund(matchId: string) {
		const holds = this.matches.get(matchId);
		if (holds)
			await this.settle(matchId, holds, { matchId, aborted: true });
	}
	async refundOpenMatches() {
		const open = [...this.matches.keys()];
		for (const id of open) await this.refund(id);
		return open.length;
	}
	async close() {}
}
