# Liar's Table

Mobile-first multiplayer Liar's Dice for the office, with wider layouts for tablets and desktops. Players join from a phone browser with a link,
QR code or 5-letter room code. Play coins only, no real money.

## Run it

Needs Node 22.12 or newer.

```bash
npm run setup          # install both apps
npm run dev:server     # terminal 1: API and sockets on :3001
npm run dev:client     # terminal 2: client on :5173 (proxies to :3001)
```

Without `MONGODB_URI` the server keeps everything in memory, which is fine for trying it out.
To use MongoDB Atlas, copy `Backend/.env.example` to `Backend/.env` and fill in the URI.

To try it on phones on the same Wi-Fi, use the production build and open `http://<your-ip>:3001`:

```bash
npm run build && npm start
```

### Deploy on Render

`render.yaml` describes the single web service (build `npm run build`, start `npm start`).
Set `MONGODB_URI` in the dashboard and allow Render's outbound addresses in Atlas Network Access.
With `NODE_ENV=production` the server refuses to start without a database.

### Tests

```bash
npm test                                   # rules unit tests and socket-level full games
cd Frontend && npm run build
cd ../Backend && npm run simulate          # full games in real Chrome at 360px wide
WIDTH=1440 HEIGHT=800 npm run simulate   # the same at desktop size
```

All tests live in `Backend/tests/`. Delete that folder to remove them; the app still builds and runs.
(The `simulate` script then has nothing to run.) To also test the MongoDB store, set
`TEST_MONGODB_URI` to a **disposable** replica set or Atlas cluster.

## Rules

**Dice.** A bid is "at least Q dice showing F" across the table, with no wild numbers. A raise needs a
higher Q, or the same Q with a higher F. On your turn, raise or call "Liar!". All dice are then
revealed: if the bid is true the caller loses a die, otherwise the bidder does. The loser opens the
next hand, or the next player if the loser is out. Turns last 20 seconds; on timeout the server calls
Liar, or bids 1 x 2 if there is no bid yet.

**Normal match.** 3-8 players, 5 dice each, 200 coins each into the pot, winner takes it.

| Players | Out in round 1 | Round 2 | Round 3 (final) |
|--------:|:--------------:|:-------:|:---------------:|
| 3 | 1 | final, 1 | |
| 4 | 1 | 1 | 1 |
| 5 | 1 | 1 | 2 |
| 6 | 2 | 1 | 2 |
| 7 | 2 | 2 | 2 |
| 8 | 2 | 2 | 3 |

A round ends when that many players have no dice. Survivors get 5 new dice.

**Tournament.** 2, 4, 8, 16 or 32 teams of 2-4, 3 dice per player, two teams per table, all tables at
once. Turns alternate between the teams and rotate through each team's members. The member who made
the losing bid or call loses the die. A team is out when none of its members has dice. The champions
split 10,000 coins.

**Coins, betting, gifting.** Everyone starts with 1000 at signup; balances never go below zero.
Watchers and knocked-out players get one bet per match, placed before the first hand or between
rounds. A correct bet returns twice the stake and gives the backed player or team a bonus equal to the
stake (split within a team). A wrong bet is lost. Gift by username or player ID to anyone in the room.

## Choices made

Where the brief was open or contradicted itself:

- **Accounts.** The brief says both "just a nickname" and "username and password". It uses a unique
  username plus password; the username is the display name.
- **Out-of-dice team members** are skipped in the rotation, since they have no die left to lose.
- **Teammates cannot see each other's dice.** Nobody receives another player's dice before a reveal.
- **Tournament watchers can bet** too, as well as knocked-out teams.
- **Gifting** is open in the lobby, between rounds and after the match, not during a round.
- **Breaks** last 30 seconds (the host can skip them) and reveals 6 seconds. There is a betting break
  before the first hand only when a watcher is online.
- **Starting** is blocked while a seated player is offline; the host can remove them.
- **Bids** cannot exceed the number of dice on the table. A random player opens the first hand.
- **Disconnecting mid-match** keeps your seat. Your turns time out until you return.

### How it is built

- `Backend/src/game/`: pure rules (bids, hands, rounds, bracket, payouts), no sockets or database.
- `Backend/src/rooms/`: match state and timers. Each room processes one command at a time.
- `Backend/src/sockets.ts`: input checks; each viewer gets their own snapshot containing only their dice.
- `Backend/src/store/`: MongoDB, or memory. Coin changes are transactions with a balance check.
- `Frontend/`: React, Vite and Tailwind. It imports the shared types and bid rules from the backend.

Server dice come from Node's cryptographic random generator. Passwords are hashed with scrypt, and
only a hash of each session token is stored.

## Known limits

- **Rooms live in server memory.** A restart or redeploy ends running matches. Entry fees and bets are
  refunded at the next start. Only one server instance can run.
- **Render's free plan sleeps** when idle, which also clears rooms, and the first visit is slow.
- **No password reset.**
- **Coin farming is possible**: someone can sign up extra accounts and gift themselves their 1000.
- **No top-ups.** With fewer than 200 coins you can only watch a normal match unless someone gifts you.
- **An absent host** stalls the lobby and "Back to lobby" until they return or leave. Running matches
  carry on without them.
- The big screen needs a signed-in browser. There is no chat or sound.
- Tested with automated clients and desktop Chrome at phone, tablet and desktop sizes, **not yet on physical phones or
  Safari**, and not against your Atlas cluster.
