import type { Bid } from "../shared/protocol.ts";
import {
	RuleError,
	countFace,
	isValidBid,
	rollDice,
	type Roll,
} from "./rules.ts";

/**
 * One table playing a series of hands. Pure: every function returns a new state.
 * `solo`: turns go clockwise through the seats.
 * `teams`: turns alternate between the two teams, and each team rotates through its members.
 * Players without dice are skipped.
 */
export type Mode = "solo" | "teams";

export interface Player {
	id: string;
	team: number;
	dice: number;
	hand: number[];
}

export interface TableState {
	mode: Mode;
	players: Player[];
	turn: number;
	bid: Bid | null;
	history: Bid[];
	handNo: number;
	/** teams mode: seat index of the member who last had the turn, per team. */
	lastOfTeam: Record<number, number>;
}

export interface CallOutcome {
	bid: Bid;
	count: number;
	truthful: boolean;
	callerId: string;
	loserId: string;
	dice: Record<string, number[]>;
}

export function totalDice(t: TableState): number {
	return t.players.reduce((n, p) => n + p.dice, 0);
}

export function teamsAlive(t: TableState): number[] {
	return [...new Set(t.players.filter((p) => p.dice > 0).map((p) => p.team))];
}

/** Seat that moves after `from`. */
export function nextTurn(t: TableState, from: number): number {
	const n = t.players.length;
	if (t.mode === "solo") {
		for (let step = 1; step <= n; step++) {
			const i = (from + step) % n;
			if (t.players[i].dice > 0) return i;
		}
		return from;
	}
	const fromTeam = t.players[from].team;
	const other = t.players.find((p) => p.team !== fromTeam)?.team ?? fromTeam;
	const after = t.lastOfTeam[other] ?? -1;
	for (let step = 1; step <= n; step++) {
		const i = (after + step) % n;
		if (t.players[i].team === other && t.players[i].dice > 0) return i;
	}
	return from;
}

function withTurn(t: TableState, turn: number): TableState {
	return {
		...t,
		turn,
		lastOfTeam: { ...t.lastOfTeam, [t.players[turn].team]: turn },
	};
}

function deal(players: Player[], roll: Roll): Player[] {
	return players.map((p) => ({ ...p, hand: rollDice(p.dice, roll) }));
}

export function newTable(
	mode: Mode,
	entries: { id: string; team: number }[],
	diceEach: number,
	roll: Roll,
	starter = 0,
): TableState {
	const players = deal(
		entries.map((e) => ({ ...e, dice: diceEach, hand: [] })),
		roll,
	);
	return withTurn(
		{
			mode,
			players,
			turn: starter,
			bid: null,
			history: [],
			handNo: 1,
			lastOfTeam: {},
		},
		starter,
	);
}

function requireTurn(t: TableState, playerId: string): Player {
	const player = t.players[t.turn];
	if (player.id !== playerId) throw new RuleError("It is not your turn");
	return player;
}

export function placeBid(
	t: TableState,
	playerId: string,
	q: number,
	f: number,
): TableState {
	requireTurn(t, playerId);
	if (!isValidBid(t.bid, q, f, totalDice(t)))
		throw new RuleError("That bid does not raise the last one");
	const bid = { q, f, by: playerId };
	const next = { ...t, bid, history: [...t.history, bid] };
	return withTurn(next, nextTurn(next, t.turn));
}

/** Reveals every die and takes one from whoever was wrong. */
export function callLiar(
	t: TableState,
	playerId: string,
): { table: TableState; outcome: CallOutcome } {
	const caller = requireTurn(t, playerId);
	const bid = t.bid;
	if (!bid) throw new RuleError("There is no bid to call");
	const count = countFace(
		t.players.map((p) => p.hand),
		bid.f,
	);
	const truthful = count >= bid.q;
	const loserId = truthful ? caller.id : bid.by;
	const dice = Object.fromEntries(t.players.map((p) => [p.id, p.hand]));
	const players = t.players.map((p) =>
		p.id === loserId ? { ...p, dice: p.dice - 1 } : p,
	);
	return {
		table: { ...t, players },
		outcome: { bid, count, truthful, callerId: caller.id, loserId, dice },
	};
}

/** Seat that opens the next hand: the loser, or the player after them if they are out. */
export function starterAfter(t: TableState, loserId: string): number {
	const loser = t.players.findIndex((p) => p.id === loserId);
	if (t.players[loser].dice > 0) return loser;
	// Alternation and rotation both continue from the seat that just dropped out.
	return nextTurn(
		{
			...t,
			lastOfTeam: { ...t.lastOfTeam, [t.players[loser].team]: loser },
		},
		loser,
	);
}

export function nextHand(
	t: TableState,
	loserId: string,
	roll: Roll,
): TableState {
	const starter = starterAfter(t, loserId);
	const next = {
		...t,
		players: deal(t.players, roll),
		bid: null,
		history: [],
		handNo: t.handNo + 1,
	};
	return withTurn(next, starter);
}

/** What happens when the turn timer runs out. */
export function timeoutMove(
	t: TableState,
): { type: "liar" } | { type: "bid"; q: number; f: number } {
	return t.bid ? { type: "liar" } : { type: "bid", q: 1, f: 2 };
}
