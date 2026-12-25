/** Round structure of a normal match: how many players drop out in each round. */
const PLANS: Record<number, number[]> = {
	3: [1, 1],
	4: [1, 1, 1],
	5: [1, 1, 2],
	6: [2, 1, 2],
	7: [2, 2, 2],
	8: [2, 2, 3],
};

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;

export interface Progress {
	plan: number[];
	round: number;
	outThisRound: number;
	/** In the order they went out. */
	eliminated: string[];
}

export function startProgress(playerCount: number): Progress {
	const plan = PLANS[playerCount];
	if (!plan)
		throw new Error(
			`A normal match needs ${MIN_PLAYERS}-${MAX_PLAYERS} players`,
		);
	return { plan, round: 0, outThisRound: 0, eliminated: [] };
}

export function eliminate(
	p: Progress,
	playerId: string,
): { progress: Progress; roundOver: boolean; matchOver: boolean } {
	const out = p.outThisRound + 1;
	const roundOver = out >= p.plan[p.round];
	const matchOver = roundOver && p.round === p.plan.length - 1;
	return {
		progress: {
			...p,
			eliminated: [...p.eliminated, playerId],
			outThisRound: roundOver ? 0 : out,
			round: roundOver && !matchOver ? p.round + 1 : p.round,
		},
		roundOver,
		matchOver,
	};
}
