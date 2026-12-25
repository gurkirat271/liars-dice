import { describe, expect, it } from "vitest";
import { advance, makeBracket, roundDone } from "../../src/game/bracket.ts";
import { betPayouts, splitEvenly } from "../../src/game/coins.ts";
import { eliminate, startProgress } from "../../src/game/match.ts";
import { MemoryStore } from "../../src/store/memory.ts";

describe("rounds", () => {
	it.each([
		[3, [1, 1]],
		[4, [1, 1, 1]],
		[5, [1, 1, 2]],
		[6, [2, 1, 2]],
		[7, [2, 2, 2]],
		[8, [2, 2, 3]],
	])(
		"%i players lose %j per round and leave one winner",
		(players, perRound) => {
			let progress = startProgress(players);
			const rounds: number[] = [];
			let count = 0;
			for (let i = 0; ; i++) {
				const step = eliminate(progress, `p${i}`);
				progress = step.progress;
				count++;
				if (step.roundOver) {
					rounds.push(count);
					count = 0;
				}
				if (step.matchOver) break;
			}
			expect(rounds).toEqual(perRound);
			expect(progress.eliminated).toHaveLength(players - 1);
		},
	);
});

describe("bracket", () => {
	it("moves winners on until one team remains", () => {
		let b = makeBracket([0, 1, 2, 3]);
		b = advance(b, "r0m0", 1);
		expect(roundDone(b, 0)).toBe(false);
		b = advance(b, "r0m1", 2);
		expect(b[1][0].teams).toEqual([1, 2]);
		b = advance(b, "r1m0", 2);
		expect(b[1][0].winner).toBe(2);
	});
	it("only allows power-of-two team counts", () => {
		expect(
			makeBracket(Array.from({ length: 32 }, (_, i) => i)),
		).toHaveLength(5);
		expect(() => makeBracket([0, 1, 2])).toThrow();
	});
});

describe("coins", () => {
	it("splits whole coins without losing any", () => {
		expect(
			splitEvenly(10_000, ["a", "b", "c"]).map((p) => p.amount),
		).toEqual([3334, 3333, 3333]);
	});
	it("pays correct bettors twice their stake plus a bonus to the backed side", () => {
		const bets = [
			{ bettorId: "x", targetId: "t", amount: 100 },
			{ bettorId: "y", targetId: "other", amount: 50 },
		];
		expect(betPayouts(bets, "t", ["m", "n"])).toEqual([
			{ userId: "x", amount: 200 },
			{ userId: "m", amount: 50 },
			{ userId: "n", amount: 50 },
		]);
	});
	it("never goes below zero, and refunds unfinished matches once", async () => {
		const store = new MemoryStore();
		const user = {
			id: "u",
			username: "u",
			publicId: "P",
			passwordHash: "",
			coins: 300,
		};
		await store.createUser(user);
		await store.createUser({
			...user,
			id: "v",
			username: "v",
			publicId: "Q",
		});
		await store.openMatch("m");
		expect(await store.hold("m", "u", 200)).toBe(true);
		expect(await store.hold("m", "u", 200)).toBe(false);
		expect(await store.transfer("u", "v", 101)).toBe(false);
		expect(await store.refundOpenMatches()).toBe(1);
		expect(
			await store.settle("m", [{ userId: "u", amount: 999 }], {}),
		).toBe(false);
		expect((await store.userById("u"))!.coins).toBe(300);
	});
});
