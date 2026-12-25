import { describe, expect, it } from "vitest";
import {
	countFace,
	isValidBid,
	minimumBid,
	randomBelow,
} from "../../src/game/rules.ts";
import {
	callLiar,
	newTable,
	nextHand,
	placeBid,
	timeoutMove,
	type TableState,
} from "../../src/game/table.ts";

/** Rolls the given faces in order, repeating. */
const scripted = (...faces: number[]) => {
	let i = 0;
	return () => faces[i++ % faces.length];
};
const seats = (...ids: string[]) => ids.map((id, team) => ({ id, team }));
const turnId = (t: TableState) => t.players[t.turn].id;

describe("bids", () => {
	it("needs a higher quantity, or the same quantity with a higher face", () => {
		const prev = { q: 3, f: 4 };
		expect(isValidBid(prev, 3, 5, 15)).toBe(true);
		expect(isValidBid(prev, 4, 1, 15)).toBe(true);
		expect(isValidBid(prev, 3, 4, 15)).toBe(false);
		expect(isValidBid(prev, 3, 3, 15)).toBe(false);
		expect(isValidBid(prev, 2, 6, 15)).toBe(false);
	});
	it("rejects values outside the table", () => {
		expect(isValidBid(null, 0, 2, 15)).toBe(false);
		expect(isValidBid(null, 16, 2, 15)).toBe(false);
		expect(isValidBid(null, 1, 7, 15)).toBe(false);
		expect(isValidBid(null, 1.5, 2, 15)).toBe(false);
	});
	it("knows the smallest raise", () => {
		expect(minimumBid(null, 15)).toEqual({ q: 1, f: 1 });
		expect(minimumBid({ q: 3, f: 6 }, 15)).toEqual({ q: 4, f: 1 });
		expect(minimumBid({ q: 15, f: 6 }, 15)).toBeNull();
	});
	it("counts only the named face (no wild ones)", () => {
		expect(
			countFace(
				[
					[1, 1, 3],
					[3, 1, 6],
				],
				3,
			),
		).toBe(2);
	});
});

describe("randomBelow", () => {
	it.each([3, 4, 5, 6, 7, 8, 32])(
		"gives each of %i results the same chance",
		(n) => {
			// Feed in all 36 pairs of rolls once and count what comes out before any reroll.
			const counts = Array(n).fill(0);
			for (let v = 0; v < 36 - (36 % n); v++) {
				const rolls = [Math.floor(v / 6) + 1, (v % 6) + 1];
				counts[randomBelow(n, () => rolls.shift()!)]++;
			}
			expect(new Set(counts).size).toBe(1);
			// The uneven tail is rerolled, here into 0.
			if (36 % n) expect(randomBelow(n, scripted(6, 6, 1, 1))).toBe(0);
		},
	);
});

describe("a hand", () => {
	const table = () =>
		newTable("solo", seats("a", "b", "c"), 5, scripted(2, 3, 4, 5, 6));

	it("deals five dice each and goes clockwise", () => {
		let t = table();
		expect(t.players.map((p) => p.hand.length)).toEqual([5, 5, 5]);
		t = placeBid(t, "a", 1, 2);
		expect(turnId(t)).toBe("b");
		t = placeBid(t, "b", 1, 3);
		t = placeBid(t, "c", 2, 2);
		expect(turnId(t)).toBe("a");
	});
	it("refuses moves out of turn, weak raises and calling with no bid", () => {
		expect(() => placeBid(table(), "b", 1, 2)).toThrow("not your turn");
		expect(() => callLiar(table(), "a")).toThrow("no bid");
		expect(() => placeBid(placeBid(table(), "a", 2, 2), "b", 2, 2)).toThrow(
			"does not raise",
		);
	});
	it("takes a die from the caller when the bid is true", () => {
		const t = placeBid(table(), "a", 3, 4);
		const { outcome, table: after } = callLiar(t, "b");
		expect(outcome).toMatchObject({
			count: 3,
			truthful: true,
			loserId: "b",
			callerId: "b",
		});
		expect(after.players.map((p) => p.dice)).toEqual([5, 4, 5]);
	});
	it("takes a die from the bidder when the bid is false", () => {
		const t = placeBid(table(), "a", 4, 4);
		expect(callLiar(t, "b").outcome).toMatchObject({
			truthful: false,
			loserId: "a",
		});
	});
	it("lets the loser open the next hand", () => {
		const { table: after } = callLiar(placeBid(table(), "a", 3, 4), "b");
		const next = nextHand(after, "b", scripted(1));
		expect(turnId(next)).toBe("b");
		expect(next.bid).toBeNull();
		expect(next.players[1].hand).toEqual([1, 1, 1, 1]);
	});
	it("passes to the next player when the loser is out, and skips them", () => {
		let t = newTable("solo", seats("a", "b", "c"), 1, scripted(2));
		t = placeBid(t, "a", 1, 2);
		const { table: after } = callLiar(t, "b");
		const next = nextHand(after, "b", scripted(2));
		expect(turnId(next)).toBe("c");
		expect(turnId(placeBid(next, "c", 1, 2))).toBe("a");
		expect(turnId(placeBid(placeBid(next, "c", 1, 2), "a", 2, 2))).toBe(
			"c",
		);
	});
	it("on timeout bids 1 x 2 to open, otherwise calls", () => {
		expect(timeoutMove(table())).toEqual({ type: "bid", q: 1, f: 2 });
		expect(timeoutMove(placeBid(table(), "a", 1, 2))).toEqual({
			type: "liar",
		});
	});
});

describe("team tables", () => {
	const entries = [
		{ id: "a1", team: 0 },
		{ id: "a2", team: 0 },
		{ id: "a3", team: 0 },
		{ id: "b1", team: 1 },
		{ id: "b2", team: 1 },
	];
	const order = (t: TableState, moves: number) => {
		const seen = [turnId(t)];
		for (let q = 1; q <= moves; q++) {
			t = placeBid(t, turnId(t), q, 2);
			seen.push(turnId(t));
		}
		return seen;
	};

	it("alternates teams and rotates within each, even with unequal sizes", () => {
		const t = newTable("teams", entries, 3, scripted(2));
		expect(order(t, 7)).toEqual([
			"a1",
			"b1",
			"a2",
			"b2",
			"a3",
			"b1",
			"a1",
			"b2",
		]);
	});
	it("skips members with no dice and keeps alternating", () => {
		const t = newTable("teams", entries, 3, scripted(2));
		t.players[1].dice = 0;
		expect(order(t, 4)).toEqual(["a1", "b1", "a3", "b2", "a1"]);
	});
	it("hands the opening to the other team when the loser drops out", () => {
		let t = newTable("teams", entries, 1, scripted(2));
		t = placeBid(t, "a1", 1, 2);
		const { table: after } = callLiar(t, "b1");
		// a1 has just had a turn, so team 0 rotates on to a2.
		expect(turnId(nextHand(after, "b1", scripted(2)))).toBe("a2");
	});
});
