import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { randomInt } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type ErrorRequestHandler } from "express";
import { Server } from "socket.io";
import { authRouter } from "./auth.ts";
import type { Config } from "./config.ts";
import type { Roll } from "./game/rules.ts";
import { createGame } from "./sockets.ts";
import type { Store } from "./store/types.ts";

const clientDir = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../../Frontend/dist",
);

export function createApp(
	store: Store,
	config: Config,
	roll: Roll = () => randomInt(1, 7),
) {
	const app = express();
	app.set("trust proxy", 1);
	const server = createServer(app);
	const io = new Server(server, { maxHttpBufferSize: 4096 });
	const game = createGame(io, store, config, roll);

	app.get("/api/health", (_req, res) => void res.json({ ok: true }));
	app.use("/api", authRouter(store, game.activeRoom));
	app.use(
		"/api",
		(_req, res) => void res.status(404).json({ error: "Not found" }),
	);

	if (existsSync(clientDir)) {
		app.use(express.static(clientDir));
		// Links such as /join/ABCDE are handled by the client.
		app.use((req, res, next) => {
			if (req.method !== "GET") return next();
			res.sendFile(path.join(clientDir, "index.html"));
		});
	}

	const onError: ErrorRequestHandler = (err, _req, res, _next) => {
		console.error(err);
		res.status(err.status ?? 500).json({ error: "Something went wrong" });
	};
	app.use(onError);

	return {
		server,
		async close() {
			game.close();
			await io.close();
		},
	};
}
