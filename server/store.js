// Where rooms live.
//
// Running as a normal server (your laptop, Render, Fly, a VPS) there is one long-lived
// process, so a Map in memory is exactly right. Running on Vercel there is no long-lived
// process at all — each request may land on a different instance — so the rooms have to
// live in something shared. That is what the Redis store is for.
//
// Both stores expose the same compare-and-swap interface, because two players really can
// act at the same moment (bidding in an auction, buying houses on someone else's turn) and
// a lost update would quietly corrupt the game.

const TTL_SECONDS = 8 * 60 * 60;     // a room nobody touches for 8 hours is gone

const redisUrl = () =>
  process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const redisToken = () =>
  process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';

export const hasRedis = () => !!(redisUrl() && redisToken());

/** True when we are somewhere that cannot keep state in memory between requests. */
export const isServerless = () => !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

// ---------------------------------------------------------------------------
// In-memory
// ---------------------------------------------------------------------------

function memoryStore() {
  /** @type {Map<string, {version:number, data:string, expires:number}>} */
  const map = new Map();

  const alive = (e) => e && e.expires > Date.now();

  const sweep = () => {
    for (const [k, e] of map) if (!alive(e)) map.delete(k);
  };
  const timer = setInterval(sweep, 15 * 60 * 1000);
  timer.unref?.();

  return {
    kind: 'memory',

    async read(code) {
      const e = map.get(code);
      if (!alive(e)) return null;
      return { version: e.version, room: JSON.parse(e.data) };
    },

    async write(code, room, expectedVersion, lobby) {
      const e = map.get(code);
      const current = alive(e) ? e.version : 0;
      if (current !== expectedVersion) return { ok: false, version: current };
      const version = expectedVersion + 1;
      map.set(code, {
        version,
        data: JSON.stringify(room),
        lobby: lobby || null,
        expires: Date.now() + TTL_SECONDS * 1000,
      });
      return { ok: true, version };
    },

    async exists(code) {
      return alive(map.get(code));
    },

    async remove(code) {
      map.delete(code);
    },

    /** Games still waiting to start, for the "tap to join" list. */
    async listLobbies() {
      sweep();
      const out = [];
      for (const [code, e] of map) if (alive(e) && e.lobby) out.push({ code, ...e.lobby });
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// Upstash / Vercel KV over REST
// ---------------------------------------------------------------------------

// One round trip per write: check the version, store the room, and keep the "waiting to
// start" index up to date, all atomically.
//
// The stored value is "<version>\n<json>" so the version can be checked with a string
// slice instead of decoding the whole game on every attempt. The lobby index is a hash
// of small summaries rather than a set of codes, so listing open games costs a single
// HGETALL instead of one GET per room — which matters a lot on a metered free tier.
//
//   KEYS[1] room key   KEYS[2] lobby hash
//   ARGV[1] value      ARGV[2] expected version   ARGV[3] ttl
//   ARGV[4] code       ARGV[5] lobby summary JSON, or '' to drop it from the index
const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
if cur == false then
  if ARGV[2] ~= '0' then return -1 end
else
  local nl = string.find(cur, '\\n', 1, true)
  if nl == nil then return -1 end
  if string.sub(cur, 1, nl - 1) ~= ARGV[2] then return -1 end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
if ARGV[5] == '' then
  redis.call('HDEL', KEYS[2], ARGV[4])
else
  redis.call('HSET', KEYS[2], ARGV[4], ARGV[5])
  redis.call('EXPIRE', KEYS[2], ARGV[3])
end
return 1
`;

function redisStore() {
  const base = redisUrl().replace(/\/+$/, '');
  const token = redisToken();
  const KEY = (code) => `hm:room:${code}`;
  const INDEX = 'hm:lobbies';

  async function cmd(command) {
    const res = await fetch(base, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    if (!res.ok) throw new Error(`Redis ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    if (json.error) throw new Error(`Redis: ${json.error}`);
    return json.result;
  }

  async function pipeline(commands) {
    if (!commands.length) return [];
    const res = await fetch(`${base}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`Redis ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    return json.map(r => (r.error ? null : r.result));
  }

  const split = (raw) => {
    if (typeof raw !== 'string') return null;
    const nl = raw.indexOf('\n');
    if (nl < 0) return null;
    return { version: Number(raw.slice(0, nl)), room: JSON.parse(raw.slice(nl + 1)) };
  };

  return {
    kind: 'redis',

    async read(code) {
      return split(await cmd(['GET', KEY(code)]));
    },

    async write(code, room, expectedVersion, lobby) {
      const version = expectedVersion + 1;
      const value = `${version}\n${JSON.stringify(room)}`;
      const ok = await cmd([
        'EVAL', CAS_SCRIPT, '2', KEY(code), INDEX,
        value, String(expectedVersion), String(TTL_SECONDS), code,
        lobby ? JSON.stringify(lobby) : '',
      ]);
      if (Number(ok) !== 1) {
        const cur = split(await cmd(['GET', KEY(code)]));
        return { ok: false, version: cur?.version ?? 0 };
      }
      return { ok: true, version };
    },

    async exists(code) {
      return Number(await cmd(['EXISTS', KEY(code)])) === 1;
    },

    async remove(code) {
      await pipeline([['DEL', KEY(code)], ['HDEL', INDEX, code]]);
    },

    /** A single HGETALL, however many games are open. */
    async listLobbies() {
      const raw = await cmd(['HGETALL', INDEX]);
      if (!raw) return [];
      // Upstash returns either a flat [k, v, k, v] array or an object, depending on version.
      const entries = Array.isArray(raw)
        ? raw.reduce((acc, v, i, arr) => (i % 2 ? acc : [...acc, [arr[i], arr[i + 1]]]), [])
        : Object.entries(raw);

      const out = [];
      const stale = [];
      for (const [code, json] of entries) {
        let summary = null;
        try { summary = typeof json === 'string' ? JSON.parse(json) : json; } catch { /* ignore */ }
        // A room can expire without a final write, leaving its summary behind.
        if (!summary || Date.now() - (summary.at || 0) > TTL_SECONDS * 1000) stale.push(code);
        else out.push({ code, ...summary });
      }
      if (stale.length) {
        cmd(['HDEL', INDEX, ...stale]).catch(() => {});
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------

let singleton = null;

export function store() {
  if (!singleton) singleton = hasRedis() ? redisStore() : memoryStore();
  return singleton;
}

/**
 * A serverless deployment with no Redis configured cannot work — each request would see a
 * different, empty world. Better to say so plainly than to let people deploy a game that
 * loses every room the moment it is created.
 */
export function configProblem() {
  if (isServerless() && !hasRedis()) {
    return 'This deployment has no Redis configured, so it cannot remember games between ' +
           'requests. Add a Redis store (Upstash via the Vercel Marketplace is free) and ' +
           'redeploy. See README.md.';
  }
  return null;
}
