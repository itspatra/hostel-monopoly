// Plays a real game over plain HTTP — no websocket anywhere — which is exactly how the
// Vercel deployment works. Starts the server in poll mode on its own port, drives two
// players through the API, and checks that both of them see the same thing.
//
//   node test/api-flow.mjs

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3179;
const BASE = `http://127.0.0.1:${PORT}`;

let failures = 0;
const check = (cond, label) => {
  if (cond) console.log(`  ok    ${label}`);
  else { failures++; console.error(`  FAIL  ${label}`); }
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function get(p) {
  const r = await fetch(`${BASE}${p}`, { cache: 'no-store' });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(p, body) {
  const r = await fetch(`${BASE}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

/** A player that only ever speaks HTTP, like a browser on Vercel would. */
class Client {
  constructor(name) { this.name = name; this.version = 0; this.seen = []; }

  adopt(res) {
    this.code = res.code; this.id = res.playerId;
    this.version = res.version || 0; this.state = res.state;
  }
  async create() { this.adopt((await post('/api/session', { kind: 'create', name: this.name })).body); }
  async join(code) {
    const r = await post('/api/session', { kind: 'join', code, name: this.name });
    if (r.body.error) throw new Error(`${this.name} could not join: ${r.body.error}`);
    this.adopt(r.body);
  }
  async act(type, payload = {}) {
    const r = await post('/api/action', { code: this.code, playerId: this.id, type, payload });
    return r.body;
  }
  /** One poll, exactly as the browser does it. */
  async poll() {
    const q = new URLSearchParams({ code: this.code, since: String(this.version), playerId: this.id });
    const r = await get(`/api/state?${q}`);
    if (r.body.error) throw new Error(`${this.name} poll failed: ${r.body.error}`);
    this.state = r.body.state;
    this.version = r.body.version;
    if (r.body.events?.length) this.seen.push(...r.body.events);
    return r.body;
  }
}

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await get('/api/health');
      if (r.body.ok) return true;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  return false;
}

async function main() {
  console.log(`Starting the server in poll mode on ${PORT}…`);
  const srv = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js'), '--poll'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  try {
    if (!await waitForServer()) throw new Error('server never became healthy');

    const cfg = (await get('/api/config')).body;
    check(cfg.transport === 'poll', `config reports poll transport (got "${cfg.transport}")`);
    check(!cfg.problem, 'no configuration problem reported');

    // --- lobby ----------------------------------------------------------
    const a = new Client('Asha');
    const b = new Client('Bikram');
    await a.create();
    check(!!a.code && a.code.length === 5, `room created (${a.code})`);

    const listed = (await get('/api/rooms')).body.rooms || [];
    check(listed.some(r => r.code === a.code), 'waiting room appears in /api/rooms');

    await b.join(a.code);
    check(b.state.players.length === 2, 'second player joined');

    // Asha should learn about it by polling, not by being told directly.
    await a.poll();
    check(a.state.players.length === 2, 'host sees the new player after one poll');
    check(a.seen.some(e => e.type === 'joined'), 'host received a "joined" event');

    // --- a rejected move is reported, not silently dropped ---------------
    const tooEarly = await b.act('roll');
    check(!!tooEarly.error, `rolling before the start is refused ("${tooEarly.error}")`);

    // --- start ------------------------------------------------------------
    const started = await a.act('start');
    check(!started.error, 'host started the game');
    await a.poll(); await b.poll();
    check(a.state.phase !== 'lobby' && b.state.phase !== 'lobby', 'both players left the lobby');
    check(a.version === b.version, `both on the same version (${a.version} / ${b.version})`);

    // --- play --------------------------------------------------------------
    const clients = { [a.id]: a, [b.id]: b };
    let turns = 0, rolls = 0, buys = 0, auctions = 0;

    for (let step = 0; step < 400 && turns < 30; step++) {
      const me = clients[a.state.currentId] || a;
      await me.poll();
      const s = me.state;
      if (s.phase === 'gameover') break;

      if (s.auction) {
        const bidder = clients[s.auction.bidderId];
        if (bidder) { await bidder.act('passBid'); auctions++; }
        else break;
      } else if (s.debt) {
        const who = clients[s.debt.debtorId];
        if (who) {
          const owned = Object.keys(s.deeds).filter(p => s.deeds[p].owner === who.id);
          const r = owned.length ? await who.act('mortgage', { pos: Number(owned[0]) }) : { error: 'x' };
          if (r.error) await who.act('bankrupt');
        }
      } else if (s.phase === 'await_buy') {
        const who = clients[s.pending.playerId];
        if (who) {
          const r = await who.act('buy');
          if (r.error) await who.act('declineBuy'); else buys++;
        }
      } else if (s.phase === 'preroll') {
        const cur = clients[s.currentId];
        if (cur) {
          if (s.players.find(p => p.id === cur.id)?.inJail) await cur.act('payJailFine');
          const r = await cur.act('roll');
          if (!r.error) rolls++;
        }
      } else if (s.phase === 'turnend') {
        const cur = clients[s.currentId];
        if (cur) { const r = await cur.act('endTurn'); if (!r.error) turns++; }
      }
      // keep both views fresh
      await a.poll(); await b.poll();
    }

    check(rolls > 5, `dice were rolled over HTTP (${rolls} rolls, ${turns} turns)`);
    check(buys + auctions > 0, `property changed hands (${buys} bought, ${auctions} auction passes)`);

    await a.poll(); await b.poll();
    check(a.version === b.version, 'both players ended on the same version');
    check(JSON.stringify(a.state.deeds) === JSON.stringify(b.state.deeds),
      'both players see an identical board');
    check(JSON.stringify(a.state.players.map(p => [p.name, p.cash, p.pos]))
       === JSON.stringify(b.state.players.map(p => [p.name, p.cash, p.pos])),
      'both players see identical cash and positions');

    const diceEvents = a.seen.filter(e => e.type === 'dice');
    check(diceEvents.length > 0, `dice events were delivered by polling (${diceEvents.length})`);
    check(diceEvents.every(e => Number.isFinite(e.seed)),
      'every dice event carries a seed, so all screens animate the same throw');

    // --- reconnect ---------------------------------------------------------
    const back = await post('/api/session', { kind: 'rejoin', code: a.code, playerId: a.id });
    check(!back.body.error && back.body.playerId === a.id, 'a player can rejoin their seat');

    const strangerSeat = await post('/api/session', { kind: 'rejoin', code: a.code, playerId: 'p999' });
    check(!!strangerSeat.body.error, 'rejoining a seat that does not exist is refused');

    const ghost = await get('/api/state?code=ZZZZZ&since=0');
    check(ghost.status === 404, 'unknown room returns 404');

    // --- a started game is no longer advertised ---------------------------
    const after = (await get('/api/rooms')).body.rooms || [];
    check(!after.some(r => r.code === a.code), 'a game in progress is not listed as joinable');

  } finally {
    srv.kill();
  }

  await checkVercelAdapter();

  console.log(failures ? `\nFAILED — ${failures} check(s)` : '\nPASSED — HTTP-only play works');
  process.exit(failures ? 1 : 0);
}

/**
 * The flow above went through Express. Vercel uses a different adapter around the very same
 * handler, so poke that one directly with a fake req/res — otherwise a typo in the adapter
 * would only ever show up after a deploy.
 */
async function checkVercelAdapter() {
  console.log('\nChecking the Vercel adapter…');
  const mod = await import(
    pathToFileURL(path.join(ROOT, 'api', '[...path].js')).href);
  const handler = mod.default;
  check(typeof handler === 'function', 'api/[...path].js exports a handler');

  const call = (method, pathParts, query = {}, body = {}) => new Promise((resolve) => {
    const req = { method, url: `/api/${pathParts.join('/')}`, query: { path: pathParts, ...query }, body };
    const res = {
      statusCode: 0, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(payload) { resolve({ status: this.statusCode, body: payload, headers: this.headers }); },
      end() { resolve({ status: this.statusCode, body: null, headers: this.headers }); },
    };
    handler(req, res);
  });

  const cfg = await call('GET', ['config']);
  check(cfg.status === 200 && cfg.body.transport === 'poll', 'adapter serves /api/config as poll');
  check((cfg.headers['cache-control'] || '').includes('no-store'),
    'adapter sets no-store, so polls are never cached');

  const board = await call('GET', ['board']);
  check(board.status === 200 && board.body.board?.length === 40, 'adapter serves the 40-square board');

  const made = await call('POST', ['session'], {}, { kind: 'create', name: 'Adapter' });
  check(made.status === 200 && !!made.body.code, `adapter created a room (${made.body.code})`);

  const st = await call('GET', ['state'], { code: made.body.code, since: '0' });
  check(st.status === 200 && st.body.state?.phase === 'lobby', 'adapter serves room state');

  const nope = await call('GET', ['nonsense']);
  check(nope.status === 404, 'adapter 404s an unknown endpoint');
}

main().catch((err) => { console.error('\nERROR:', err); process.exit(1); });
