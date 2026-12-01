// Exercises the Redis-backed store — the one the Vercel deployment uses — against a small
// stand-in for the Upstash REST API. The stand-in implements the handful of commands the
// store issues, including the semantics of the compare-and-swap script, so a mistake in the
// command shapes, the version encoding or the lobby index shows up here instead of after a
// deploy.
//
//   node test/redis-store.mjs

import http from 'node:http';

let failures = 0;
const check = (cond, label) => {
  if (cond) console.log(`  ok    ${label}`);
  else { failures++; console.error(`  FAIL  ${label}`); }
};

// ---------------------------------------------------------------------------
// A very small Redis, speaking Upstash's REST dialect
// ---------------------------------------------------------------------------

function fakeUpstash() {
  /** @type {Map<string, {kind:'str'|'hash', v:any}>} */
  const db = new Map();
  const seen = [];                 // every command, so we can count round trips

  const run = (args) => {
    const op = String(args[0]).toUpperCase();
    seen.push(op);
    switch (op) {
      case 'GET': {
        const e = db.get(args[1]);
        return e && e.kind === 'str' ? e.v : null;
      }
      case 'SET':
        db.set(args[1], { kind: 'str', v: String(args[2]) });
        return 'OK';
      case 'EXISTS':
        return db.has(args[1]) ? 1 : 0;
      case 'DEL': {
        const had = db.delete(args[1]);
        return had ? 1 : 0;
      }
      case 'EXPIRE':
        return 1;
      case 'HSET': {
        const e = db.get(args[1]) || { kind: 'hash', v: new Map() };
        e.v.set(args[2], String(args[3]));
        db.set(args[1], e);
        return 1;
      }
      case 'HDEL': {
        const e = db.get(args[1]);
        if (!e) return 0;
        let n = 0;
        for (const f of args.slice(2)) if (e.v.delete(f)) n++;
        return n;
      }
      case 'HGETALL': {
        const e = db.get(args[1]);
        if (!e || e.kind !== 'hash') return [];
        const flat = [];
        for (const [k, v] of e.v) flat.push(k, v);
        return flat;                       // the flat form, as real Upstash returns
      }
      case 'EVAL': {
        // Emulates server/store.js's CAS_SCRIPT. Keep the two in step.
        const nKeys = Number(args[2]);
        const keys = args.slice(3, 3 + nKeys);
        const a = args.slice(3 + nKeys);
        const [value, expected, , code, lobbyJson] = a;

        const cur = db.get(keys[0]);
        if (!cur) {
          if (expected !== '0') return -1;
        } else {
          const raw = cur.v;
          const nl = raw.indexOf('\n');
          if (nl < 0) return -1;
          if (raw.slice(0, nl) !== expected) return -1;
        }
        db.set(keys[0], { kind: 'str', v: String(value) });
        const idx = db.get(keys[1]) || { kind: 'hash', v: new Map() };
        if (lobbyJson === '') idx.v.delete(code);
        else idx.v.set(code, String(lobbyJson));
        db.set(keys[1], idx);
        return 1;
      }
      default:
        return null;
    }
  };

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed;
      try { parsed = JSON.parse(body || '[]'); } catch { parsed = []; }
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith('/pipeline')) {
        res.end(JSON.stringify(parsed.map(cmd => ({ result: run(cmd) }))));
      } else {
        res.end(JSON.stringify({ result: run(parsed) }));
      }
    });
  });

  return { server, db, seen };
}

// ---------------------------------------------------------------------------

async function main() {
  const fake = fakeUpstash();
  await new Promise(r => fake.server.listen(0, '127.0.0.1', r));
  const port = fake.server.address().port;

  // Must be set before the store module decides which backend to use.
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';

  const S = await import('../server/store.js');
  const R = await import('../server/rooms.js');

  check(S.hasRedis(), 'store detects the Redis configuration');
  check(S.store().kind === 'redis', 'store selected the Redis backend');

  try {
    // --- the raw store ---------------------------------------------------
    const room = { game: { phase: 'lobby', players: [] }, log: [], updatedAt: Date.now() };
    const w1 = await S.store().write('AAAAA', room, 0, { players: 1, host: 'A', names: ['A'], at: Date.now() });
    check(w1.ok && w1.version === 1, 'first write lands at version 1');

    const r1 = await S.store().read('AAAAA');
    check(r1 && r1.version === 1, 'read returns version 1');
    check(r1.room.game.phase === 'lobby', 'read returns the room intact');

    const stale = await S.store().write('AAAAA', room, 0, null);
    check(!stale.ok && stale.version === 1,
      'a write against a stale version is rejected, and reports the real one');

    const w2 = await S.store().write('AAAAA', room, 1, null);
    check(w2.ok && w2.version === 2, 'a write against the current version succeeds');

    check(await S.store().exists('AAAAA'), 'exists() finds the room');
    check(!(await S.store().exists('ZZZZZ')), 'exists() does not find a room that is not there');

    // --- the lobby index --------------------------------------------------
    await S.store().write('BBBBB', room, 0, { players: 2, host: 'B', names: ['B', 'C'], at: Date.now() });
    const lobbies = await S.store().listLobbies();
    check(lobbies.some(l => l.code === 'BBBBB' && l.host === 'B'), 'a waiting game is in the index');
    check(!lobbies.some(l => l.code === 'AAAAA'),
      'passing no summary removes a game from the index (it started)');

    const before = fake.seen.length;
    await S.store().listLobbies();
    check(fake.seen.length - before === 1,
      'listing every open game costs exactly one Redis command');

    // --- a real game through rooms.js, on Redis ---------------------------
    const made = await R.createRoom({ name: 'Asha' });
    check(!made.error && made.code, `room created on Redis (${made.code})`);

    const joined = await R.joinRoom({ code: made.code, name: 'Bikram' });
    check(!joined.error && joined.state.players.length === 2, 'second player joined on Redis');

    const open = await R.listOpen();
    check(open.some(o => o.code === made.code), 'the new game shows up in listOpen()');

    const started = await R.act(made.code, made.playerId, 'start');
    check(!started.error, 'game started on Redis');

    const afterStart = await R.listOpen();
    check(!afterStart.some(o => o.code === made.code),
      'a started game drops out of the joinable list');

    const st = await R.getState(made.code, 0, made.playerId);
    check(!st.error && st.state.phase !== 'lobby', 'state reads back from Redis');

    let rolls = 0, auctionRounds = 0;
    for (let i = 0; i < 120; i++) {
      const s = (await R.getState(made.code, 0)).state;
      if (s.phase === 'gameover') break;
      if (s.auction) {
        // Declining a property starts an auction, which is the official rule — bid nobody
        // up, just pass it round until it closes.
        const r = await R.act(made.code, s.auction.bidderId, 'passBid');
        if (r.error) break;
        auctionRounds++;
        continue;
      }
      if (s.debt) { await R.act(made.code, s.debt.debtorId, 'bankrupt'); continue; }
      if (s.phase === 'await_buy') {
        const buyer = s.pending.playerId;
        const r = await R.act(made.code, buyer, 'buy');
        if (r.error) await R.act(made.code, buyer, 'declineBuy');
        continue;
      }
      if (s.phase === 'preroll') {
        const me = s.players.find(p => p.id === s.currentId);
        if (me?.inJail) await R.act(made.code, s.currentId, 'payJailFine');
        const r = await R.act(made.code, s.currentId, 'roll');
        if (!r.error) rolls++; else break;
        continue;
      }
      if (s.phase === 'turnend') { await R.act(made.code, s.currentId, 'endTurn'); continue; }
      break;
    }
    check(rolls > 5, `played turns against Redis (${rolls} rolls, ${auctionRounds} auction bids)`);

    // --- concurrency ------------------------------------------------------
    // Two players acting at the same instant must not clobber each other: one write wins,
    // the other retries against fresh state. Both must be reflected in the end.
    const probe = await R.createRoom({ name: 'One' });
    await R.joinRoom({ code: probe.code, name: 'Two' });
    const [t1, t2] = await Promise.all([
      R.act(probe.code, probe.playerId, 'chat', { text: 'first' }),
      R.act(probe.code, probe.playerId, 'chat', { text: 'second' }),
    ]);
    check(!t1.error && !t2.error, 'two simultaneous actions both succeeded');
    const after = await R.getState(probe.code, 1);
    const texts = (after.events || []).filter(e => e.type === 'chat').map(e => e.text);
    check(texts.includes('first') && texts.includes('second'),
      'neither simultaneous action was lost');

  } finally {
    fake.server.close();
  }

  console.log(failures ? `\nFAILED — ${failures} check(s)` : '\nPASSED — the Redis store works');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error('\nERROR:', err); process.exit(1); });
