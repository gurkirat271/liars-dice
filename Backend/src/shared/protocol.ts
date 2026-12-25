// Types shared by server and client. Types only, so the client bundle gets no server code.

export interface Bid {
	q: number;
	f: number;
	by: string;
}
export type MatchKind = "normal" | "tournament";
export type Phase = "lobby" | "intermission" | "playing" | "finished";
export type Role = "player" | "watcher";

export interface Me {
	id: string;
	username: string;
	publicId: string;
	coins: number;
	activeRoom: string | null;
}

export interface MemberView {
	id: string;
	name: string;
	publicId: string;
	role: Role;
	team: number | null;
	online: boolean;
	isHost: boolean;
	/** Out of the match: disqualified player, or member of a knocked-out team. */
	out: boolean;
}

export interface SeatView {
	id: string;
	name: string;
	team: number;
	diceCount: number;
	online: boolean;
}

export interface RevealView {
	bid: Bid;
	count: number;
	truthful: boolean;
	callerId: string;
	loserId: string;
	timedOut: boolean;
	dice: Record<string, number[]>;
}

export interface TableView {
	id: string;
	stage: "bidding" | "reveal" | "done";
	teams: number[];
	seats: SeatView[];
	turnId: string;
	turnSeq: number;
	msLeft: number;
	/** Full length of a turn, for the timer bar. */
	turnMs: number;
	handNo: number;
	bid: Bid | null;
	history: Bid[];
	totalDice: number;
	reveal: RevealView | null;
	winnerTeam: number | null;
	/** Only ever filled with the viewer's own dice. */
	yourDice: number[] | null;
}

export interface BracketMatchView {
	id: string;
	teams: [number | null, number | null];
	winner: number | null;
	live: boolean;
}

export interface BetView {
	targetId: string;
	targetName: string;
	amount: number;
}

export interface ResultView {
	positions: { place: number; name: string; detail: string }[];
	winnerName: string;
	prize: number;
	shares: { name: string; amount: number }[];
	bets: {
		bettorName: string;
		targetName: string;
		amount: number;
		won: boolean;
	}[];
}

export interface RoomView {
	code: string;
	kind: MatchKind;
	phase: Phase;
	youId: string | null;
	hostId: string;
	teamCount: number;
	members: MemberView[];
	pot: number;
	roundNo: number;
	totalRounds: number;
	/** Time left in the intermission. */
	msLeft: number;
	myTableId: string | null;
	/** It is the viewer's turn at their own table, even if they are looking at another one. */
	yourTurn: boolean;
	table: TableView | null;
	bracket: BracketMatchView[][] | null;
	yourBet: BetView | null;
	canBet: boolean;
	betTargets: { id: string; name: string }[];
	results: ResultView | null;
}

export type Ack = { ok: true; code?: string } | { ok: false; error: string };
