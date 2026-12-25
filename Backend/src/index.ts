import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { MemoryStore } from "./store/memory.ts";
import { MongoStore } from "./store/mongo.ts";
import type { Store } from "./store/types.ts";

try {
	process.loadEnvFile();
} catch {
	// No .env file: rely on the real environment.
}

const config = loadConfig();

let store: Store;
if (config.mongoUri) {
	store = await MongoStore.connect(config.mongoUri);
} else if (process.env.NODE_ENV === "production") {
	throw new Error("MONGODB_URI must be set in production");
} else {
	console.warn(
		"MONGODB_URI is not set: using an in-memory store. Accounts and coins are lost on restart.",
	);
	store = new MemoryStore();
}

const refunded = await store.refundOpenMatches();
if (refunded)
	console.log(`Refunded ${refunded} unfinished match(es) from the last run`);

createApp(store, config).server.listen(config.port, () =>
	console.log(`Liar's Table on http://localhost:${config.port}`),
);
