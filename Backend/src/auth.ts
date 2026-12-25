import {
	createHash,
	randomBytes,
	randomInt,
	randomUUID,
	scrypt,
	timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { Router, json, type Request } from "express";
import { STARTING_COINS } from "./game/coins.ts";
import type { Store, User } from "./store/types.ts";
import type { Me } from "./shared/protocol.ts";

const scryptAsync = promisify(scrypt) as (
	pw: string,
	salt: Buffer,
	len: number,
) => Promise<Buffer>;

export const hashToken = (token: string) =>
	createHash("sha256").update(token).digest("hex");

export async function hashPassword(password: string) {
	const salt = randomBytes(16);
	return `${salt.toString("hex")}:${(await scryptAsync(password, salt, 32)).toString("hex")}`;
}

export async function checkPassword(password: string, stored: string) {
	const [salt, hash] = stored.split(":");
	return timingSafeEqual(
		Buffer.from(hash, "hex"),
		await scryptAsync(password, Buffer.from(salt, "hex"), 32),
	);
}

/** No 0/O or 1/I, so ids and room codes can be read aloud. */
export function shortCode(length: number) {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	return Array.from(
		{ length },
		() => alphabet[randomInt(alphabet.length)],
	).join("");
}

/** Slows password guessing. Keyed by IP and username because an office shares one IP. */
function limiter(max: number, windowMs: number) {
	const hits = new Map<string, { n: number; reset: number }>();
	return (key: string) => {
		const now = Date.now();
		if (hits.size > 10_000) hits.clear();
		const h = hits.get(key);
		if (!h || h.reset < now) hits.set(key, { n: 1, reset: now + windowMs });
		else if (++h.n > max) return false;
		return true;
	};
}

export function authRouter(
	store: Store,
	activeRoom: (userId: string) => string | null,
) {
	const router = Router();
	router.use(json({ limit: "2kb" }));
	const allow = limiter(10, 60_000);

	const toMe = (u: User): Me => ({
		id: u.id,
		username: u.username,
		publicId: u.publicId,
		coins: u.coins,
		activeRoom: activeRoom(u.id),
	});
	const bearer = (req: Request) =>
		req.headers.authorization?.replace(/^Bearer /, "") ?? "";

	async function signIn(user: User) {
		const token = randomBytes(32).toString("hex");
		await store.addSession(user.id, hashToken(token));
		return { token, me: toMe(user) };
	}

	function credentials(req: Request) {
		const { username, password } = (req.body ?? {}) as Record<
			string,
			unknown
		>;
		return {
			username: typeof username === "string" ? username.trim() : "",
			password: typeof password === "string" ? password : "",
		};
	}

	router.post("/signup", async (req, res) => {
		const { username, password } = credentials(req);
		if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
			return void res
				.status(400)
				.json({ error: "Username: 3-16 letters, numbers or _" });
		}
		if (password.length < 6 || password.length > 100) {
			return void res
				.status(400)
				.json({ error: "Password needs at least 6 characters" });
		}
		const passwordHash = await hashPassword(password);
		// A publicId collision is astronomically unlikely; it would surface as "taken" and a retry fixes it.
		const user = await store.createUser({
			id: randomUUID(),
			username,
			publicId: shortCode(6),
			passwordHash,
			coins: STARTING_COINS,
		});
		if (!user)
			return void res
				.status(409)
				.json({ error: "That username is taken" });
		res.json(await signIn(user));
	});

	router.post("/login", async (req, res) => {
		const { username, password } = credentials(req);
		if (!allow(`${req.ip}:${username.toLowerCase()}`)) {
			return void res
				.status(429)
				.json({ error: "Too many attempts. Wait a minute." });
		}
		const user = await store.userByName(username);
		if (!user || !(await checkPassword(password, user.passwordHash))) {
			return void res
				.status(401)
				.json({ error: "Wrong username or password" });
		}
		res.json(await signIn(user));
	});

	router.get("/me", async (req, res) => {
		const user = await store.userByToken(hashToken(bearer(req)));
		if (!user) return void res.status(401).json({ error: "Signed out" });
		res.json(toMe(user));
	});

	router.post("/logout", async (req, res) => {
		await store.removeSession(hashToken(bearer(req)));
		res.json({});
	});

	return router;
}
