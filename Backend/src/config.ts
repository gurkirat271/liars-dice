const ms = (name: string, fallback: number) =>
	Number(process.env[name]) || fallback;

/** The timer overrides exist so simulations can run quickly. */
export function loadConfig() {
	return {
		port: ms("PORT", 3001),
		mongoUri: process.env.MONGODB_URI ?? "",
		turnMs: ms("TURN_MS", 20_000),
		revealMs: ms("REVEAL_MS", 6_000),
		breakMs: ms("BREAK_MS", 30_000),
	};
}

export type Config = ReturnType<typeof loadConfig>;
