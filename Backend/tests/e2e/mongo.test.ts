// Runs only when TEST_MONGODB_URI points at a disposable replica set (Atlas or local).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoStore } from "../../src/store/mongo.ts";
import { startServer } from "./harness.ts";

const uri = process.env.TEST_MONGODB_URI;

describe.skipIf(!uri)("MongoDB store", () => {
	const db = `liars_test_${Date.now()}`;
	let store: MongoStore;
	beforeAll(async () => {
		store = await MongoStore.connect(uri!, db);
	});
	afterAll(() => store.close());

	const user = async (name: string, coins: number) => {
		const id = randomUUID();
		await store.createUser({
			id,
			username: name,
			publicId: id.slice(0, 6),
			passwordHash: "x",
			coins,
		});
		return id;
	};
	const coins = async (id: string) => (await store.userById(id))!.coins;

	it("keeps usernames unique regardless of case", async () => {
		await user("Sam", 1000);
		expect(
			await store.createUser({
				id: randomUUID(),
				username: "sAM",
				publicId: "zzz",
				passwordHash: "x",
				coins: 1,
			}),
		).toBeNull();
		expect((await store.userByName("SAM"))!.username).toBe("Sam");
	});

	it("never overdraws, even with concurrent spends", async () => {
		const a = await user("aaa", 300);
		const b = await user("bbb", 0);
		const results = await Promise.all(
			Array.from({ length: 10 }, () => store.transfer(a, b, 100)),
		);
		expect(results.filter(Boolean)).toHaveLength(3);
		expect([await coins(a), await coins(b)]).toEqual([0, 300]);
		expect(await store.transfer(b, "nobody", 10).catch(() => false)).toBe(
			false,
		);
		expect(await coins(b)).toBe(300);
	});

	it("settles a match once and refunds unfinished ones", async () => {
		const a = await user("ccc", 500);
		await store.openMatch("one");
		expect(await store.hold("one", a, 200)).toBe(true);
		const payout = [{ userId: a, amount: 600 }];
		const settled = await Promise.all([
			store.settle("one", payout, {}),
			store.settle("one", payout, {}),
		]);
		expect(settled.filter(Boolean)).toHaveLength(1);
		expect(await coins(a)).toBe(900);

		await store.openMatch("two");
		await store.hold("two", a, 400);
		expect(await store.refundOpenMatches()).toBe(1);
		expect(await coins(a)).toBe(900);
	});

	it("pays nobody when any part of a payout fails", async () => {
		const a = await user("ddd", 100);
		await store.openMatch("three");
		const bad = [
			{ userId: a, amount: 50 },
			{ userId: "nobody", amount: 50 },
		];
		await expect(store.settle("three", bad, {})).rejects.toThrow();
		expect(await coins(a)).toBe(100);
		expect(
			await store.settle("three", [{ userId: a, amount: 50 }], {}),
		).toBe(true);
	});

	it("runs a whole match on MongoDB", async () => {
		const server = await startServer(
			{ turnMs: 40, revealMs: 5, breakMs: 20 },
			store,
		);
		const bots = [
			await server.bot("m_one"),
			await server.bot("m_two"),
			await server.bot("m_three"),
		];
		const code = await bots[0].ok("room:create", { kind: "normal" });
		for (const b of bots.slice(1))
			await b.ok("room:join", { code, as: "player" });
		await bots[0].ok("match:start");
		await bots[0].until((v) => v.phase === "finished", 60_000);
		await new Promise((done) => setTimeout(done, 500));
		const balances = await Promise.all(bots.map((b) => coins(b.id)));
		expect(balances.sort((a, b) => a - b)).toEqual([800, 800, 1400]);
		await server.close();
	}, 90_000);
});
