import { afterEach, describe, expect, it } from "vitest";
import { Bot, startServer } from "./harness.ts";

let server: Awaited<ReturnType<typeof startServer>>;
afterEach(() => server.close());

async function room(players: number, watchers = 0) {
	const bots: Bot[] = [];
	for (let i = 0; i < players + watchers; i++)
		bots.push(await server.bot(`user_${i}`));
	const code = await bots[0].ok("room:create", { kind: "normal" });
	for (const [i, bot] of bots.entries()) {
		if (i)
			await bot.ok("room:join", {
				code,
				as: i < players ? "player" : "watcher",
			});
	}
	return {
		code,
		bots,
		players: bots.slice(0, players),
		watchers: bots.slice(players),
	};
}
const coins = async (bot: Bot) => (await server.store.userById(bot.id))!.coins;

describe("normal match", () => {
	it.each([3, 4, 5, 6, 7, 8])(
		"plays a full %i-player match to one winner",
		async (n) => {
			server = await startServer();
			const { bots } = await room(n);
			bots.forEach((b) => b.play());
			await bots[0].ok("match:start");
			// The host skips the breaks between rounds.
			for (;;) {
				const s = await bots[0].until(
					(v) => v.phase === "intermission" || v.phase === "finished",
				);
				if (s.phase === "finished") break;
				await bots[0].send("match:continue");
				await bots[0].until((v) => v.phase !== "intermission");
			}
			const s = bots[0].state!;
			expect(s.results!.positions.map((p) => p.place)).toEqual(
				Array.from({ length: n }, (_, i) => i + 1),
			);
			const balances = await Promise.all(bots.map(coins));
			expect(balances.sort((a, b) => a - b)).toEqual([
				...Array(n - 1).fill(800),
				800 + 200 * n,
			]);
		},
		60_000,
	);

	it("never sends anyone else dice before a reveal", async () => {
		server = await startServer();
		const { bots, code } = await room(3, 1);
		const screen = await server.bot("screen");
		await screen.ok("room:screen", { code });
		bots.slice(0, 3).forEach((b) => b.play());
		await bots[0].ok("match:start");
		await bots[0].until((v) => v.phase === "finished");
		for (const viewer of [...bots, screen]) {
			for (const s of viewer.seen) {
				if (!s.table) continue;
				const playing = s.table.seats.some(
					(seat) => seat.id === viewer.id,
				);
				if (!playing) expect(s.table.yourDice).toBeNull();
				if (s.table.stage === "bidding")
					expect(s.table.reveal).toBeNull();
				expect(s.table.seats.every((seat) => !("hand" in seat))).toBe(
					true,
				);
			}
		}
	}, 60_000);

	it("applies the timeout rules when nobody acts", async () => {
		server = await startServer({ turnMs: 60, revealMs: 40 });
		const { bots } = await room(3);
		await bots[0].ok("match:start");
		const opened = await bots[0].until((v) => v.table?.bid != null);
		expect(opened.table!.bid).toMatchObject({ q: 1, f: 2 });
		const revealed = await bots[0].until(
			(v) => v.table?.stage === "reveal",
		);
		expect(revealed.table!.reveal!.timedOut).toBe(true);
	});

	it("lets a disconnected player reconnect to the same seat and dice", async () => {
		server = await startServer({ turnMs: 20_000 });
		const { bots, code } = await room(3);
		await bots[0].ok("match:start");
		const before = await bots[1].until((v) => v.table?.yourDice != null);
		bots[1].disconnect();
		await bots[0].until(
			(v) =>
				v.table!.seats.find((s) => s.id === bots[1].id)!.online ===
				false,
		);
		bots[1].state = null;
		await bots[1].connect();
		await bots[1].ok("room:open", { code });
		const after = await bots[1].until((v) => v.table != null);
		expect(after.table!.yourDice).toEqual(before.table!.yourDice);
		expect(after.table!.seats.map((s) => s.id)).toEqual(
			before.table!.seats.map((s) => s.id),
		);
	});

	it("rejects stale and out-of-turn moves and bad input", async () => {
		server = await startServer({ turnMs: 20_000 });
		const { bots } = await room(3);
		await bots[0].ok("match:start");
		const s = await bots[0].until((v) => v.table != null);
		const current = bots.find((b) => b.id === s.table!.turnId)!;
		const other = bots.find((b) => b !== current)!;
		const seq = s.table!.turnSeq;
		expect((await other.send("table:bid", { q: 1, f: 2, seq })).ok).toBe(
			false,
		);
		expect(
			(await current.send("table:bid", { q: 1, f: 2, seq: seq - 1 })).ok,
		).toBe(false);
		expect((await current.send("table:bid", { q: 99, f: 2, seq })).ok).toBe(
			false,
		);
		expect(
			(await current.send("table:bid", { q: "1", f: 2, seq })).ok,
		).toBe(false);
		expect((await current.send("table:bid", { q: 1, f: 2, seq })).ok).toBe(
			true,
		);
	});

	it("handles watchers, role switching, bets and gifts", async () => {
		server = await startServer({ breakMs: 20_000 });
		const { bots, players, watchers, code } = await room(3, 2);
		const [host] = players;
		const [w, x] = watchers;

		await x.ok("lobby:role", { role: "player" });
		await x.ok("lobby:role", { role: "watcher" });
		await w.ok("gift:send", { to: x.publicId, amount: 100 });
		expect(
			(await w.send("gift:send", { to: x.name, amount: 5000 })).ok,
		).toBe(false);
		expect((await w.send("gift:send", { to: w.name, amount: 1 })).ok).toBe(
			false,
		);
		expect([await coins(w), await coins(x)]).toEqual([900, 1100]);

		players.forEach((b) => b.play());
		await host.ok("match:start");
		await w.until((v) => v.phase === "intermission");
		expect((await x.send("lobby:role", { role: "player" })).ok).toBe(false);
		expect(
			(
				await players[1].send("bet:place", {
					targetId: host.id,
					amount: 10,
				})
			).ok,
		).toBe(false);
		await w.ok("bet:place", { targetId: players[0].id, amount: 100 });
		await x.ok("bet:place", { targetId: players[1].id, amount: 100 });
		expect(
			(await w.send("bet:place", { targetId: players[1].id, amount: 10 }))
				.ok,
		).toBe(false);

		const late = await server.bot("late");
		await late.ok("room:join", { code, as: "player" });
		expect(
			(await late.until((v) => v.members.length === 6)).members.at(-1)!
				.role,
		).toBe("watcher");

		for (;;) {
			const s = await host.until(
				(v) => v.phase === "intermission" || v.phase === "finished",
			);
			if (s.phase === "finished") break;
			expect((await host.send("match:continue")).ok).toBe(true);
			await host.until((v) => v.phase !== "intermission");
		}
		const winner = host.state!.results!.positions[0].name;
		const expected = new Map(bots.map((b) => [b.name, 1000]));
		const add = (name: string, n: number) =>
			expected.set(name, expected.get(name)! + n);
		add(w.name, -200); // gift 100, stake 100
		add(x.name, 0); // +100 gift, -100 stake
		players.forEach((p) => add(p.name, -200));
		add(winner, 600);
		if (winner === players[0].name) (add(w.name, 200), add(winner, 100));
		if (winner === players[1].name) (add(x.name, 200), add(winner, 100));
		for (const b of bots)
			expect([b.name, await coins(b)]).toEqual([
				b.name,
				expected.get(b.name),
			]);

		await host.ok("match:rematch");
		expect(
			(await host.until((v) => v.phase === "lobby")).results,
		).toBeNull();
	}, 60_000);

	it("removes kicked and departed members, and passes on the host", async () => {
		server = await startServer();
		const { bots } = await room(3, 1);
		await bots[0].ok("lobby:kick", { userId: bots[3].id });
		await bots[0].ok("room:leave");
		const s = await bots[1].until((v) => v.members.length === 2);
		expect(s.hostId).toBe(bots[1].id);
		expect((await bots[3].send("lobby:role", { role: "player" })).ok).toBe(
			false,
		);
	});
});
