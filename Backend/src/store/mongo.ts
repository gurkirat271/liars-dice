import {
	MongoClient,
	MongoServerError,
	type ClientSession,
	type Collection,
} from "mongodb";
import type { Payout } from "../game/coins.ts";
import type { Store, User } from "./types.ts";

interface UserDoc extends Omit<User, "id"> {
	_id: string;
	usernameLower: string;
	sessions: string[];
}
interface MatchDoc {
	_id: string;
	status: "open" | "closed";
	holds: Payout[];
	createdAt: Date;
}

const toUser = (d: UserDoc | null): User | null =>
	d && {
		id: d._id,
		username: d.username,
		publicId: d.publicId,
		passwordHash: d.passwordHash,
		coins: d.coins,
	};

export class MongoStore implements Store {
	private client: MongoClient;
	private users: Collection<UserDoc>;
	private matches: Collection<MatchDoc>;
	private results: Collection;

	private constructor(client: MongoClient, dbName: string) {
		this.client = client;
		const db = client.db(dbName);
		this.users = db.collection<UserDoc>("users");
		this.matches = db.collection<MatchDoc>("matches");
		this.results = db.collection("results");
	}

	static async connect(uri: string, dbName = "liars_table") {
		const client = new MongoClient(uri);
		await client.connect();
		const store = new MongoStore(client, dbName);
		await store.users.createIndex({ usernameLower: 1 }, { unique: true });
		await store.users.createIndex({ publicId: 1 }, { unique: true });
		await store.users.createIndex({ sessions: 1 });
		await store.matches.createIndex({ status: 1 });
		return store;
	}

	async createUser(user: User) {
		const { id, ...rest } = user;
		try {
			await this.users.insertOne({
				_id: id,
				...rest,
				usernameLower: user.username.toLowerCase(),
				sessions: [],
			});
			return user;
		} catch (e) {
			if (e instanceof MongoServerError && e.code === 11000) return null;
			throw e;
		}
	}
	async userById(id: string) {
		return toUser(await this.users.findOne({ _id: id }));
	}
	async userByName(username: string) {
		return toUser(
			await this.users.findOne({ usernameLower: username.toLowerCase() }),
		);
	}
	async userByToken(tokenHash: string) {
		return toUser(await this.users.findOne({ sessions: tokenHash }));
	}
	async addSession(userId: string, tokenHash: string) {
		// Keep the ten newest sign-ins.
		await this.users.updateOne(
			{ _id: userId },
			{ $push: { sessions: { $each: [tokenHash], $slice: -10 } } },
		);
	}
	async removeSession(tokenHash: string) {
		await this.users.updateOne(
			{ sessions: tokenHash },
			{ $pull: { sessions: tokenHash } },
		);
	}

	/** All coin moves are transactions: each one happens completely or not at all. */
	private async transaction<T>(
		fn: (session: ClientSession) => Promise<T>,
	): Promise<T> {
		const session = this.client.startSession();
		try {
			return await session.withTransaction(() => fn(session));
		} finally {
			await session.endSession();
		}
	}
	private async debit(
		userId: string,
		amount: number,
		session: ClientSession,
	) {
		const r = await this.users.updateOne(
			{ _id: userId, coins: { $gte: amount } },
			{ $inc: { coins: -amount } },
			{ session },
		);
		return r.modifiedCount === 1;
	}
	private async credit(
		userId: string,
		amount: number,
		session: ClientSession,
	) {
		const r = await this.users.updateOne(
			{ _id: userId },
			{ $inc: { coins: amount } },
			{ session },
		);
		if (r.matchedCount !== 1)
			throw new Error(`Cannot pay unknown user ${userId}`);
	}

	async transfer(fromId: string, toId: string, amount: number) {
		return this.transaction(async (session) => {
			if (!(await this.debit(fromId, amount, session))) return false;
			await this.credit(toId, amount, session);
			return true;
		});
	}

	async openMatch(matchId: string) {
		await this.matches.insertOne({
			_id: matchId,
			status: "open",
			holds: [],
			createdAt: new Date(),
		});
	}
	async hold(matchId: string, userId: string, amount: number) {
		return this.transaction(async (session) => {
			if (!(await this.debit(userId, amount, session))) return false;
			const r = await this.matches.updateOne(
				{ _id: matchId, status: "open" },
				{ $push: { holds: { userId, amount } } },
				{ session },
			);
			if (r.modifiedCount !== 1)
				throw new Error(`Match ${matchId} is not open`);
			return true;
		});
	}
	async settle(matchId: string, payouts: Payout[], result: object) {
		return this.transaction(async (session) => {
			// Claiming the match first means payouts can never be applied twice.
			const claimed = await this.matches.updateOne(
				{ _id: matchId, status: "open" },
				{ $set: { status: "closed" } },
				{ session },
			);
			if (claimed.modifiedCount !== 1) return false;
			for (const p of payouts)
				await this.credit(p.userId, p.amount, session);
			await this.results.insertOne(
				{ ...result, finishedAt: new Date() },
				{ session },
			);
			return true;
		});
	}
	async refund(matchId: string) {
		const match = await this.matches.findOne({
			_id: matchId,
			status: "open",
		});
		if (match)
			await this.settle(matchId, match.holds, { matchId, aborted: true });
	}
	async refundOpenMatches() {
		const open = await this.matches.find({ status: "open" }).toArray();
		for (const m of open) await this.refund(m._id);
		return open.length;
	}
	async close() {
		await this.client.close();
	}
}
