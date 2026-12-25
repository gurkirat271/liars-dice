// Drives the built client in real Chrome: one isolated browser context per person.
// Usage: npm run build (in Frontend), then `npm run simulate` (in Backend).
import { mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright-core";
import { createApp } from "../../src/app.ts";
import { MemoryStore } from "../../src/store/memory.ts";

const shots = process.env.SHOTS ?? "tests/browser/screenshots";
mkdirSync(shots, { recursive: true });

const config = {
	port: 0,
	mongoUri: "",
	turnMs: 6000,
	revealMs: 700,
	breakMs: 60_000,
};
const app = createApp(new MemoryStore(), config);
await new Promise<void>((done) => app.server.listen(0, done));
const base = `http://localhost:${(app.server.address() as AddressInfo).port}`;
const browser: Browser = await chromium.launch({
	channel: process.env.BROWSER_CHANNEL ?? "chrome",
});
const problems: string[] = [];

/** WIDTH and HEIGHT set the window size; the default is a small phone. */
const size = {
	width: Number(process.env.WIDTH) || 360,
	height: Number(process.env.HEIGHT) || 740,
};

async function person(
	name: string,
	path = "/signup",
	viewport = size,
): Promise<Page> {
	const context = await browser.newContext({
		viewport,
		hasTouch: viewport.width < 500,
	});
	const page = await context.newPage();
	page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
	page.on("console", (m) => {
		if (m.type() === "error") problems.push(`${name}: ${m.text()}`);
	});
	await page.goto(base + path);
	await page.getByLabel("Username").fill(name);
	await page.getByLabel("Password").fill("secret123");
	await page
		.getByRole("button", { name: /create account|log in/i })
		.first()
		.click();
	if (path.startsWith("/join/")) {
		await page
			.getByRole("button", { name: "I already have an account" })
			.waitFor({ state: "detached" })
			.catch(() => {});
	}
	return page;
}

/** The hand number in the last state the server sent each page. */
const handNo = new WeakMap<Page, number>();
function trackHand(page: Page) {
	page.on("websocket", (ws) =>
		ws.on("framereceived", ({ payload }) => {
			const text = String(payload);
			if (text.startsWith('42["state"'))
				handNo.set(
					page,
					JSON.parse(text.slice(2))[1].table?.handNo ?? 0,
				);
		}),
	);
}

/** Invitees follow the link, switch the form to sign-up, then pick a role. */
async function invitee(
	name: string,
	code: string,
	as: "play" | "watch",
): Promise<Page> {
	const context = await browser.newContext({
		viewport: size,
		hasTouch: size.width < 500,
	});
	const page = await context.newPage();
	trackHand(page);
	page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
	page.on("console", (m) => {
		if (m.type() === "error") problems.push(`${name}: ${m.text()}`);
	});
	await page.goto(`${base}/join/${code}`);
	await page.getByRole("button", { name: /new here/i }).click();
	await page.getByLabel("Username").fill(name);
	await page.getByLabel("Password").fill("secret123");
	await page.getByRole("button", { name: "Create account" }).click();
	await page.getByRole("button", { name: `Join to ${as}` }).click();
	await page.waitForURL(`**/room/${code}`);
	return page;
}

async function shot(page: Page, name: string) {
	const width = await page.evaluate(
		() => document.documentElement.scrollWidth,
	);
	const view = page.viewportSize()!.width;
	if (width > view)
		problems.push(`${name}: page is ${width}px wide on a ${view}px screen`);
	await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Takes a turn through the UI if it is this page's turn. */
async function takeTurn(page: Page) {
	const liar = page.getByRole("button", { name: "Liar!" });
	if (!(await liar.isVisible())) return;
	const bid = page.getByRole("button", { name: /^Bid / });
	const enabled = (button: typeof bid) =>
		button.isEnabled({ timeout: 500 }).catch(() => false);
	const call =
		(await enabled(liar)) &&
		(Math.random() < 0.45 || !(await enabled(bid)));
	// The turn can move on between looking and tapping; that is not a failure.
	await (call ? liar : bid).click({ timeout: 1000 }).catch(() => {});
}

async function playUntil(
	pages: Page[],
	host: Page,
	done: () => Promise<boolean>,
	onTick?: () => Promise<void>,
) {
	const end = Date.now() + 240_000;
	while (!(await done())) {
		if (Date.now() > end) throw new Error("match did not finish in time");
		for (const page of pages) await takeTurn(page);
		const skip = host.getByRole("button", { name: "Deal now" });
		if (await skip.isVisible())
			await skip.click({ timeout: 1000 }).catch(() => {});
		await onTick?.();
		await host.waitForTimeout(150);
	}
}

const finished = (page: Page) => () =>
	page.getByText("Finishing positions").isVisible();

async function normalMatch() {
	const host = await person("Asha");
	await shot(host, "01-home");
	await host.getByRole("button", { name: "Create a game" }).click();
	await shot(host, "02-create");
	await host.getByRole("button", { name: "Create room" }).click();
	await host.waitForURL("**/room/*");
	const code = host.url().split("/").pop()!;

	const bo = await invitee("Bob", code, "play");
	let cy = await invitee("Cyn", code, "play");
	const dee = await invitee("Dee", code, "watch");
	const screen = await host.context().newPage();
	await screen.setViewportSize({ width: 1280, height: 720 });
	await screen.goto(`${base}/screen/${code}`);
	await screen.getByText("Dee").waitFor();
	await shot(screen, "03-screen-lobby");
	await screen.getByRole("button", { name: "Exit big screen" }).click();
	await screen.waitForURL(`**/room/${code}`);
	await screen.getByRole("button", { name: "Start match" }).waitFor();
	await screen.goBack();
	await screen.getByText("Scan to join").waitFor();
	await shot(host, "04-lobby");
	await host.getByRole("button", { name: "How to play" }).click();
	await shot(host, "05-how-to-play");
	await host.getByRole("button", { name: "Got it" }).click();

	// Copying the code, with the clipboard API and without it (plain http on a phone).
	await host
		.context()
		.grantPermissions(["clipboard-read", "clipboard-write"]);
	const copied = async () => {
		await host.getByRole("button", { name: "Copy code" }).click();
		await host.getByText(`Code ${code} copied`).waitFor();
		return host.evaluate(() => navigator.clipboard.readText());
	};
	if ((await copied()) !== code)
		problems.push("Copy code put the wrong text on the clipboard");
	await host.evaluate(async () => {
		await navigator.clipboard.writeText("old");
		navigator.clipboard.writeText = () =>
			Promise.reject(new Error("blocked"));
	});
	if ((await copied()) !== code)
		problems.push("Copy code fallback did not work");

	// Gifting from the lobby.
	await dee.getByRole("button", { name: /gift coins/i }).click();
	await dee.getByLabel(/^To /).fill("Bob");
	await dee.getByLabel("Coins").fill("100");
	await dee.getByRole("button", { name: "Send gift" }).click();
	await bo.getByText("1100 🪙").first().waitFor();

	await host.getByRole("button", { name: "Start match" }).click();
	await dee.getByRole("button", { name: "Place bet" }).waitFor();
	await dee.getByRole("button", { name: "Asha", exact: true }).click();
	await shot(dee, "06-betting");
	await dee.getByRole("button", { name: "Place bet" }).click();
	await dee.getByRole("heading", { name: "Your bet" }).waitFor();
	await host.getByRole("button", { name: "Deal now" }).click();

	await host.getByText(/'s turn/).waitFor();
	for (const [i, p] of [host, bo, cy].entries()) {
		if (await p.getByRole("button", { name: "Liar!" }).isVisible())
			await shot(p, "07-my-turn");
		else if (i === 0) await shot(p, "07b-waiting");
	}

	// Cy drops out (timing out on their turns), then comes back with the same token.
	// Only the row under "Your dice": a reveal or the bid buttons show other dice on the page.
	const hand = () =>
		cy
			.getByText(/^your (dice|turn)$/i)
			.locator("xpath=following-sibling::div[1]")
			.getByRole("img", { name: /die showing/ })
			.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
	const before = await hand();
	const handBefore = handNo.get(cy);
	await cy.close();
	await host.getByTitle("offline").waitFor();
	await shot(host, "08-opponent-offline");
	cy = await (
		await host
			.context()
			.browser()!
			.contexts()
			.find((c) => c.pages().length === 0)!
	).newPage();
	trackHand(cy);
	await cy.goto(`${base}/room/${code}`);
	await cy.getByText(/your (dice|turn)/i).waitFor();
	const after = await hand();
	if (before.length !== 5)
		problems.push(`expected to read 5 dice, got ${before.length}`);
	if (handNo.get(cy) !== handBefore)
		console.log(
			"note: a new hand was dealt during the reconnect, dice not compared",
		);
	else if (before.join() !== after.join())
		problems.push(`reconnect changed the hand: ${before} -> ${after}`);

	// Nobody touches anything: the server has to move the game along by itself.
	await host
		.getByText(/called Liar \(time ran out\)/)
		.waitFor({ timeout: 60_000 });
	await shot(host, "09-reveal-after-timeout");
	await shot(screen, "10-screen-game");

	let revealShot = false;
	await playUntil([host, bo, cy], host, finished(host), async () => {
		if (!revealShot && (await bo.getByText("loses a die").isVisible())) {
			await shot(bo, "11-reveal");
			revealShot = true;
		}
	});
	await shot(host, "12-results");
	await shot(screen, "13-screen-results");
	await Promise.all(browser.contexts().map((c) => c.close()));
}

async function tournament() {
	const host = await person("Host");
	await host.getByRole("button", { name: "Create a game" }).click();
	await host.getByRole("button", { name: "Tournament" }).click();
	await host.getByRole("button", { name: "I'll watch" }).click();
	await host.getByRole("button", { name: "Create room" }).click();
	await host.waitForURL("**/room/*");
	const code = host.url().split("/").pop()!;
	const players: Page[] = [];
	for (let i = 0; i < 8; i++)
		players.push(await invitee(`player_${i}`, code, "play"));
	await shot(host, "20-tournament-lobby");
	await host.getByRole("button", { name: "Start match" }).click();
	await host.getByRole("button", { name: "Deal now" }).click();
	await host.getByText("Live").first().waitFor();
	await shot(host, "21-bracket");
	await host
		.getByRole("button", { name: /Team \d.*Live/s })
		.nth(1)
		.click();
	await shot(host, "22-watch-second-table");
	let tableShot = false;
	await playUntil(players, host, finished(host), async () => {
		if (tableShot) return;
		for (const p of players) {
			if (await p.getByRole("button", { name: "Liar!" }).isVisible()) {
				await shot(p, "23-team-turn");
				tableShot = true;
				return;
			}
		}
	});
	await shot(host, "24-tournament-results");
}

try {
	// `npm run simulate -- normal` or `-- tournament` runs just one of them.
	const only = process.argv[2];
	if (only !== "tournament") {
		await normalMatch();
		console.log("normal match: finished");
	}
	if (only !== "normal") {
		await tournament();
		console.log("tournament: finished");
	}
} catch (e) {
	console.error("Page problems so far:", problems);
	throw e;
} finally {
	await browser.close();
	await app.close();
}
if (problems.length) {
	console.error("PROBLEMS:\n" + [...new Set(problems)].join("\n"));
	process.exit(1);
}
console.log("No console errors and no horizontal overflow.");
