import { afterEach, describe, expect, it } from "vitest";
import { Bot, numberLists, startServer } from "./harness.ts";

let server: Awaited<ReturnType<typeof startServer>>;
afterEach(() => server.close());

async function tournament(teams: number, size: number, watchers = 0) {
	const bots: Bot[] = [];
	for (let i = 0; i < teams * size + watchers; i++)
		bots.push(await server.bot(`user_${i}`));
	const code = await bots[0].ok("room:create", { kind: "tournament", teams });
	for (const [i, bot] of bots.entries()) {
		if (i)
			await bot.ok("room:join", {
				code,
				as: i < teams * size ? "player" : "watcher",
			});
	}
	return {
		code,
		bots,
		players: bots.slice(0, teams * size),
		watchers: bots.slice(teams * size),
	};
}

describe("tournament", () => {
	it.each([
		[2, 4],
		[4, 3],
		[8, 2],
		[32, 2],
	])(
		"plays %i teams of %i to one champion",
		async (teams, size) => {
			server = await startServer({ breakMs: 100 });
			const { players } = await tournament(teams, size);
			players.forEach((b) => b.play());
			await players[0].ok("match:start");
			const s = await players[0].until(
				(v) => v.phase === "finished",
				60_000,
			);

			expect(s.bracket!.flat().every((m) => m.winner !== null)).toBe(
				true,
			);
			expect(s.results!.positions).toHaveLength(teams);
			expect(s.results!.shares.reduce((n, p) => n + p.amount, 0)).toBe(
				10_000,
			);
			const gains = await Promise.all(
				players.map(
					async (p) =>
						(await server.store.userById(p.id))!.coins - 1000,
				),
			);
			expect(gains.filter((g) => g > 0)).toHaveLength(size);
		},
		90_000,
	);

	it("runs tables at once, lets watchers open any of them and knocked-out teams bet", async () => {
		server = await startServer({ breakMs: 20_000 });
		const { players, watchers } = await tournament(4, 2, 1);
		const [watcher] = watchers;
		await players[0].ok("match:start");

		await watcher.until((v) => v.phase === "intermission");
		await watcher.ok("bet:place", { targetId: "0", amount: 100 });
		await players[0].ok("match:continue");

		const live = await watcher.until(
			(v) => v.phase === "playing" && v.table != null,
		);
		expect(live.bracket![0].map((m) => m.live)).toEqual([true, true]);
		for (const id of ["r0m1", "r0m0"]) {
			await watcher.ok("table:watch", { tableId: id });
			const s = await watcher.until((v) => v.table!.id === id);
			expect(s.table!.yourDice).toBeNull();
			expect(s.table!.seats.every((seat) => seat.diceCount === 3)).toBe(
				true,
			);
		}

		players.forEach((b) => b.play());
		const between = await watcher.until(
			(v) => v.phase === "intermission" && v.roundNo === 1,
			60_000,
		);
		const loserTeam = between.bracket![0][0].teams.find(
			(t) => t !== between.bracket![0][0].winner,
		)!;
		const loser = players.find(
			(p) =>
				between.members.find((m) => m.id === p.id)!.team === loserTeam,
		)!;
		const target = String(between.bracket![0][0].winner);
		await loser.until((v) => v.canBet);
		await loser.ok("bet:place", { targetId: target, amount: 50 });
		await players[0].ok("match:continue");
		await players[0].until((v) => v.phase === "finished", 60_000);

		const results = players[0].state!.results!;
		const champion = results.winnerName;
		const total = (
			await Promise.all(
				[...players, watcher].map(
					async (b) => (await server.store.userById(b.id))!.coins,
				),
			)
		).reduce((a, b) => a + b, 0);
		// Prize plus, for each bet: -stake if wrong, or +stake (bettor) +stake (team) if right.
		const bets = results.bets.reduce(
			(n, b) => n + (b.won ? 2 * b.amount : -b.amount),
			0,
		);
		expect(results.bets).toHaveLength(2);
		expect(champion).toMatch(/^Team \d$/);
		expect(total).toBe(9 * 1000 + 10_000 + bets);
	}, 90_000);

	it("never shows teammates each other's dice", async () => {
		server = await startServer({ breakMs: 100 });
		const { players, watchers, code } = await tournament(4, 3, 1);
		const screen = await server.bot("screen");
		await screen.ok("room:screen", { code });
		players.forEach((b) => b.play());
		await players[0].ok("match:start");
		await players[0].until((v) => v.phase === "finished", 60_000);

		let hands = 0;
		for (const viewer of [...players, ...watchers, screen]) {
			let own: number[] | null = null;
			for (const { table } of viewer.seen) {
				if (!table) continue;
				const seated = table.seats.some((s) => s.id === viewer.id);
				if (table.stage === "bidding") {
					expect(numberLists(table)).toEqual(
						seated && table.yourDice!.length ? [".yourDice"] : [],
					);
					if (seated) own = table.yourDice;
				} else if (seated && own && table.stage === "reveal") {
					// What they were shown as "your dice" really was their own hand.
					expect(table.reveal!.dice[viewer.id]).toEqual(
						table.yourDice,
					);
					hands++;
				}
			}
		}
		expect(hands).toBeGreaterThan(20);
	}, 90_000);

	it("pays a tournament watcher who backed the champions", async () => {
		server = await startServer({ breakMs: 20_000 });
		const { players, watchers } = await tournament(2, 2, 2);
		await players[0].ok("match:start");
		for (const [i, w] of watchers.entries()) {
			await w.until((v) => v.canBet);
			await w.ok("bet:place", { targetId: String(i), amount: 101 });
		}
		players.forEach((b) => b.play());
		await players[0].ok("match:continue");
		const s = await players[0].until((v) => v.phase === "finished", 60_000);
		const champion = Number(s.results!.winnerName.slice(5)) - 1;
		const coins = async (b: Bot) =>
			(await server.store.userById(b.id))!.coins;
		expect(await coins(watchers[champion])).toBe(1101);
		expect(await coins(watchers[1 - champion])).toBe(899);
		const team = players.filter(
			(p) => s.members.find((m) => m.id === p.id)!.team === champion,
		);
		expect((await Promise.all(team.map(coins))).sort()).toEqual([
			6050, 6051,
		]);
	}, 60_000);

	it("tells a player it is their turn while they look at another table", async () => {
		server = await startServer({ turnMs: 20_000 });
		const { players } = await tournament(4, 2);
		await players[0].ok("match:start");
		const s = await players[0].until((v) => v.table != null);
		const current = players.find((p) => p.id === s.table!.turnId)!;
		const other = s.bracket![0].find((m) => m.id !== s.table!.id)!.id;
		await current.ok("table:watch", { tableId: other });
		const away = await current.until((v) => v.table?.id === other);
		expect(away.yourTurn).toBe(true);
		expect(away.table!.yourDice).toBeNull();
	});

	it("refuses to start with a short team", async () => {
		server = await startServer();
		const { players } = await tournament(2, 2);
		await players[1].ok("lobby:team", { team: 1 });
		await players[3].ok("lobby:team", { team: 1 });
		await players[2].ok("lobby:team", { team: 1 });
		const ack = await players[0].send("match:start");
		expect(ack).toMatchObject({ ok: false });
	});
});
