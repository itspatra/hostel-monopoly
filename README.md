# Hostel Monopoly

A 3D Monopoly for 2–10 people, each on their own phone, tablet or laptop. One person starts a
game and reads out a five-letter code; everyone else types it in. No board, no banker, no
arguments about whether you really have to auction that property. (You do — see
[docs/RULES.md](docs/RULES.md).)

Built to the **official Hasbro rulebook**, product C1009. The full rules research, with the
complete rent tables and all 32 cards, is in [docs/RULES.md](docs/RULES.md).

---

## Running it

You need [Node.js](https://nodejs.org) 18 or newer. Once:

```powershell
npm install
```

Then, every time you want to play:

```powershell
npm start
```

The server prints two addresses:

```
  On this computer:   http://localhost:3000
  On the same Wi-Fi:  http://192.168.1.14:3000
```

Open the **second** one on every device in the room. They all need to be on the same Wi-Fi as
the laptop running the server — hostel Wi-Fi is fine, a phone hotspot is fine.

One person clicks **Create a game**, everyone else just opens the address: any game still
waiting to start is listed on the front page, so they tap it, type a name and they're in.
Reading out the code works too, but you don't need it. Host hits **Start**, and the highest
dice roll goes first exactly as the rulebook says.

Everyone gets a short **How to play** walkthrough before their first turn — six cards covering
the board, rent, building, jail and the controls. It reads the actual settings for your game,
so if the host turned on the Free Parking jackpot it says so. The **?** button in the top bar
brings it back any time.

### Playing with people who aren't on your Wi-Fi

The server listens on every network interface, so port forwarding works as-is:

1. Forward port **3000 (TCP)** on your router to the laptop's LAN address (the one printed at
   startup).
2. Find your public address — `https://ifconfig.me` or just search "what is my IP".
3. Send them `http://<that address>:3000`. They open it and tap your game in the list.

Two things worth knowing. Your home broadband probably has a **changing public IP**, so the
address may differ next time. And **anyone who can open that link can join a lobby that hasn't
started yet** — that's what makes the no-code join work, so share it only with the people you
want in the game, and stop the server when you're finished. A game already in progress is never
listed and can't be joined.

If your ISP uses CGNAT (common with mobile broadband and some Indian fibre plans), port
forwarding won't work no matter what you set on the router, because you don't have a public
address of your own. A tunnel like `cloudflared tunnel --url http://localhost:3000` gives you a
shareable HTTPS link without touching the router.

### If the other devices can't reach it

Windows Firewall usually asks the first time you run it — say yes to private networks. If you
missed the prompt:

```powershell
New-NetFirewallRule -DisplayName "Hostel Monopoly" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private
```

Some hostel and campus networks isolate clients from each other ("AP isolation"), which blocks
this. The fix is to run a hotspot from one phone and have everyone join that.

### A different port

```powershell
$env:PORT=8080; npm start
```

---

## Playing

- **Tap any square** to see its title deed — rent at every level, house cost, mortgage value.
- **Tap a player's card** to see everything they own and offer them a trade.
- **Drag** to orbit the board, **pinch or scroll** to zoom. The ◯ button cycles table view →
  your side of the table → top-down.
- **Manage** is where you build houses, sell them back, and mortgage. Houses can be bought at
  any time, including on someone else's turn — that is the official rule and it matters.
- **Trade** works at any time too, with cash, property and Get Out of Jail Free cards.
- **♪ mutes the game**, and it remembers — mute once and it stays muted on that device.
- **?** reopens the How to play cards.
- On a PC: `space` rolls and ends turns, `M` opens Manage, `T` opens Trade, `L` the log.

Everything is live for everyone at once. The server sends one identical update to every device
in the room, so the dice, the token moving and the houses going up all happen on every screen
at the same moment — the dice even tumble the same way, because the throw is seeded on the
server. Nobody has to announce what they rolled, and nobody can see something you can't.

Your seat survives a refresh or a dropped connection — the game remembers you for eight hours.
If someone's phone dies mid-turn, the host gets a **Skip their turn** button.

### House rules

The lobby has toggles, all defaulting to the official rules. The ones worth knowing:

| Toggle | Default | |
|---|---|---|
| Mandatory auctions | **on** | Official, and the single biggest reason games drag when you skip it. |
| Even build & sell | **on** | Houses spread evenly across a colour set. |
| Limited buildings | **on** | 32 houses, 12 hotels. Hoarding houses to block opponents is a real strategy. |
| Free Parking jackpot | off | The famous house rule. Hasbro's own rulebook tells you not to. |
| Claim rent or lose it | off | Official, but tedious online. |
| Round limit | 0 (off) | Worth setting to ~40 with 7+ players, or you'll be there all night. |

---

## How it's put together

```
server/
  index.js          Long-lived server: static files, the HTTP API, websockets.
  api.js            The HTTP API itself — used by both ways of hosting.
  rooms.js          Room lifecycle and every legal action, transport-agnostic.
  store.js          Where rooms live: a Map locally, Redis when serverless.
  game/
    board.js        All 40 squares, rent tables, group data.
    cards.js        The 32 Chance / Community Chest cards, as data.
    engine.js       The rules. Authoritative; the client is never trusted.
api/
  [...path].js      Vercel entry point. A thin adapter around server/api.js.
public/
  index.html
  css/style.css
  js/
    main.js         Screens and the animation queue.
    net.js          Websocket or polling, behind one interface.
    scene3d.js      Three.js scene, camera, dice, movement.
    board-texture.js  Draws the entire board face into one canvas.
    pieces.js       The ten tokens, houses, hotels, dice — all from primitives.
    token-icons.js  2D versions of the tokens for the HUD.
    ui.js           Lobby, HUD, deeds, auctions, trades, how-to-play.
    audio.js        Every sound effect, synthesised at runtime.
scripts/
  build-vendor.mjs  Copies three.js into public/ for static hosting.
test/
  smoke.js          Plays full games with bots and asserts the rules hold.
  api-flow.mjs      Plays a game over plain HTTP, as Vercel would.
  redis-store.mjs   Exercises the Redis store against a fake Upstash.
docs/
  RULES.md          The rules research this is built from.
```

A few decisions worth explaining:

**One game engine, two ways to host it.** `server/rooms.js` knows the rules and the rooms;
it has no idea whether it is being driven by a websocket or by someone polling an HTTP
endpoint. `server/index.js` and `api/[...path].js` are both thin adapters over it, and
`public/js/net.js` is the matching seam on the client. That is why the hosted game and the
one on your laptop cannot drift apart — there is only one implementation of anything that
matters.

**The server owns the game.** Every move is validated in `engine.js`. The browser sends
intents ("I want to build a house here") and receives the new state plus a list of events to
animate. Nobody can edit their way to a hotel on Boardwalk.

**The board is one canvas texture.** All 40 squares, the colour bands, the icons and the
wordmark are drawn into a single 2048–3072px canvas in `board-texture.js`, then mapped onto
one plane. Forty separately textured tiles would look the same and cost forty times the draw
calls, which an iPad notices.

**No asset files.** The tokens, houses, hotels and dice are built from boxes, cylinders and
cones. Every sound is synthesised with the Web Audio API — dice are filtered noise bursts,
money is an FM bell, houses are a wooden knock. Nothing to download, nothing to license, and
the whole thing works with no internet once the server is running. Three.js is served out of
`node_modules`, not a CDN, for the same reason.

**Animations never block the game.** A hidden tab (someone switching apps on their phone)
stops getting animation frames, so animations are skipped outright when the page is hidden and
have a watchdog timer otherwise. Without that, a backgrounded player falls behind forever.

---

## Testing

```powershell
npm test
```

Three suites.

**The rules** (`npm run test:rules`) play 200 complete games with bots at 2–10 players,
exercising auctions, jail, trades, mortgages, bankruptcy and the building shortage, and
assert after every single step that:

- houses on the board plus houses in the Bank always equal 32 (and hotels, 12)
- nobody ever has negative cash
- nothing is ever built on a mortgaged property, or without the full colour set
- colour sets are never built unevenly
- bankrupt players own nothing
- at most two Get Out of Jail Free cards exist
- the board data matches the official figures

**The HTTP path** (`npm run test:api`) starts the server with websockets switched off and
plays a real game through the API with two clients that only ever poll — which is exactly
what the Vercel deployment does. It checks that both players converge on the same board,
that rejected moves come back as errors, that reconnecting works, and that a game in
progress stops being advertised. It then calls the Vercel adapter directly, so a typo there
cannot wait until after a deploy to show up.

**The Redis store** (`npm run test:redis`) runs the serverless storage layer against a
stand-in for the Upstash REST API: version conflicts are rejected, two simultaneous actions
both survive, and listing every open game costs exactly one Redis command.

It also reports *endless stalemates* separately from failures. Monopoly genuinely has no
termination guarantee — two cash-rich players can pass rent back and forth forever — so the
test only fails if turns stop happening, not if a game simply runs long. That is what the
round limit option is for.

Four real bugs were found and fixed this way, including a drawn Get Out of Jail Free card
going back into the deck while a player still held it, and a settled jail-fine debt leaving
the game wedged.

---

## Putting it online

Two routes. They differ in one thing: whether the host can keep a process running.

### The short version

| | Render (or Fly, Railway, a VPS) | Vercel |
|---|---|---|
| Setup | push to GitHub, click deploy | deploy, then add a Redis store |
| Extra accounts | none | one (Upstash, free) |
| How moves travel | websockets, instant | polling, about a second |
| Free-tier catch | sleeps after ~15 min idle | Redis command quota (see below) |

If you just want a link to send people, **use Render**. Vercel works and the code supports
it properly, but it is the longer road for this particular kind of app.

### Why Vercel needs the extra step

Vercel runs your code as short-lived functions. There is no process sitting there between
requests, which means two things this game would otherwise rely on are simply unavailable:

- **No websocket.** Nothing is alive to hold the connection open, so the client polls
  instead. `server/api.js` is the same handler either way; only the delivery differs.
- **No memory.** Two requests from the same player may run on different machines, so the
  rooms cannot live in a `Map`. They live in Redis instead.

Both are handled — there is nothing left for you to write — but the Redis store is a real
dependency you have to create, and a deployment without it refuses to start rather than
losing games mysteriously.

---

### Render — the quick one

1. Put the project on GitHub (`git init`, commit, push to a new repo).
2. Go to [render.com](https://render.com) → **New** → **Blueprint**, and point it at the
   repo. It reads `render.yaml` and needs nothing else.
3. You get `https://hostel-monopoly-xxxx.onrender.com`. Send that to anyone.

Websockets, in-memory rooms, exactly what runs on your laptop. The free instance sleeps
after about 15 minutes idle and takes a few seconds to wake — fine for a game you start and
then play.

### Vercel — the full one

```powershell
npx vercel login
```

```powershell
npx vercel --prod
```

That deploys and prints a URL. Open it and it will tell you it has no Redis yet — that is
the next step:

1. In the Vercel dashboard open your project → **Storage** → **Create Database** →
   **Upstash for Redis** (the free plan is enough) → connect it to the project.
2. Redeploy so the new environment variables are picked up:

```powershell
npx vercel --prod --force
```

The integration sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you. If you would rather
create the database at [upstash.com](https://upstash.com) directly, set
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` instead — the code accepts either
pair.

Check it worked:

```powershell
curl https://your-app.vercel.app/api/health
```

`{"ok":true,"storage":"redis","redis":true}` means you are done. `"storage":"memory"` means
the variables have not reached the deployment yet.

#### The Redis quota is the real constraint

Upstash's free plan allows roughly **10,000 commands a day**. Polling spends them, so the
client is deliberately careful: it polls every 0.7s while you are waiting on something
(your turn, the lobby, a live auction), eases out to 4.5s when the game is idle, drops to
10s when your tab is in the background, and each move costs two commands. A four-player
game works out around 3,000–6,000 commands an hour.

So: one or two games a day on the free plan. More than that and you want the paid tier, or
Render, where none of this applies because there is no database at all.

### Anywhere else

It is a plain Node app. `npm install && npm run build && npm start`, honour `PORT`, and it
works — with websockets, because anything that keeps a process alive supports them. Redis
is optional there and only worth adding if you want rooms to survive a restart.

---

## A note on who can join

Any game that has not started yet is listed on the front page, so people only need the
address. That is deliberate — it is what makes a bare IP or a deployed URL enough — but it
does mean anyone who can open the link can join a lobby. Games already in progress are
never listed and cannot be joined.

For a handful of friends that is the right trade. If you are putting it on a public URL and
want it locked down, start the game as soon as everyone is in: from that moment the room is
invisible and closed.
