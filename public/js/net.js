// Talking to the server, whichever kind of server it is.
//
// On a real Node host there is a websocket and moves arrive the moment they happen.
// On Vercel there is no websocket to have, so the same API is driven by polling. The rest
// of the client neither knows nor cares which it got — it calls send() and listens to
// onState().

let mode = 'poll';
let socket = null;
let seat = { code: null, playerId: null };
let version = 0;
let listener = () => {};
let pollTimer = null;
let polling = false;
let stopped = false;
let misses = 0;

// Polling is adaptive, for two reasons. People spend most of a game waiting for someone
// else to decide something, so hammering the server during the quiet stretches is wasted
// — and on a metered serverless database (the usual Vercel setup) it is wasted money.
// Right after something happens we poll fast to catch the follow-ups, then ease off.
const POLL_BUSY = 700;         // something just changed — more is probably coming
const POLL_ACTIVE = 1100;      // watching the board, nothing moving yet
const POLL_IDLE_MAX = 4500;    // long quiet stretch
const POLL_HIDDEN = 10000;     // tab in the background: slow right down, never stop
const POLL_MAX = 15000;        // after repeated failures

let quiet = 0;                 // consecutive polls that brought nothing new
let urgent = false;            // we are waiting on something and should not ease off

/**
 * Called by the client when the player is waiting on something that could land any moment:
 * the lobby filling up, their own turn, a live auction. Those are the moments where a
 * second of lag is obvious, so we keep the fast cadence instead of backing off.
 */
export function setUrgent(v) {
  const was = urgent;
  urgent = !!v;
  if (urgent && !was) { quiet = 0; schedule(0); }
}

export const transport = () => mode;

export function onState(cb) { listener = cb; }

async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

async function postJSON(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { error: body.error || `HTTP ${res.status}` };
  return body;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.appendChild(s);
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

/** Ask the server which way it wants to be talked to, then set that up. */
export async function connect() {
  let config = { transport: 'poll' };
  try { config = await getJSON('/api/config'); } catch { /* fall through to polling */ }
  mode = config.transport === 'socket' ? 'socket' : 'poll';

  if (mode === 'socket') {
    try {
      await loadScript('/socket.io/socket.io.js');
      socket = window.io({ reconnectionDelayMax: 4000 });
      socket.on('state', (msg) => {
        version = msg.version ?? version;
        listener(msg);
      });
      socket.on('connect', () => {
        if (seat.code && seat.playerId) {
          socket.emit('iam', seat.playerId);
          socket.emit('rejoin', seat, () => {});
        }
      });
      socket.on('disconnect', () => listener({ connectionLost: true }));
    } catch {
      mode = 'poll';          // websocket script missing: polling still works
    }
  }

  if (mode === 'poll') {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(0); });
  }
  return { transport: mode, problem: config.problem || null, storage: config.storage };
}

export function setSeat(code, playerId) {
  seat = { code, playerId };
  if (mode === 'socket' && socket) socket.emit('iam', playerId);
  if (mode === 'poll') schedule(0);
}

export function stop() {
  stopped = true;
  clearTimeout(pollTimer);
  socket?.close?.();
}

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

function seatFrom(res) {
  if (res && !res.error) {
    seat = { code: res.code, playerId: res.playerId };
    version = res.version ?? 0;
    if (mode === 'socket' && socket) socket.emit('iam', res.playerId);
    if (mode === 'poll') schedule(0);
  }
  return res;
}

function socketCall(event, payload) {
  return new Promise((resolve) => {
    if (!socket) return resolve({ error: 'Not connected.' });
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; resolve({ error: 'The server did not answer.' }); } }, 12000);
    socket.emit(event, payload, (res) => {
      if (done) return;
      done = true; clearTimeout(timer);
      resolve(res || {});
    });
  });
}

export async function createRoom(d) {
  return seatFrom(mode === 'socket'
    ? await socketCall('createRoom', d)
    : await postJSON('/api/session', { kind: 'create', ...d }));
}

export async function joinRoom(d) {
  return seatFrom(mode === 'socket'
    ? await socketCall('joinRoom', d)
    : await postJSON('/api/session', { kind: 'join', ...d }));
}

export async function rejoinRoom(d) {
  return seatFrom(mode === 'socket'
    ? await socketCall('rejoin', d)
    : await postJSON('/api/session', { kind: 'rejoin', ...d }));
}

// ---------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------

/** Send a move. Resolves with `{error}` if the server refused it. */
export async function send(type, payload = {}) {
  if (!seat.code || !seat.playerId) return { error: 'You are not in a game.' };

  if (mode === 'socket') return socketCall('action', { type, payload });

  const res = await postJSON('/api/action', {
    code: seat.code, playerId: seat.playerId, type, payload,
  });
  // Our own move is the one thing worth seeing immediately, so skip the poll interval
  // and drop back to the fast cadence — the other players are about to react.
  if (!res.error) { quiet = 0; schedule(0); }
  return res;
}

// ---------------------------------------------------------------------------
// Polling
// ---------------------------------------------------------------------------

function schedule(delay) {
  if (stopped || mode !== 'poll' || !seat.code) return;
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, delay);
}

function nextDelay() {
  if (misses > 0) return Math.min(POLL_MAX, POLL_ACTIVE * 2 ** misses);
  if (document.hidden) return POLL_HIDDEN;
  if (urgent || quiet === 0) return POLL_BUSY;
  // Ease from the active rate towards the idle one over about ten quiet polls.
  const t = Math.min(1, (quiet - 1) / 10);
  return Math.round(POLL_ACTIVE + (POLL_IDLE_MAX - POLL_ACTIVE) * t);
}

async function poll() {
  if (stopped || !seat.code) return;
  if (polling) { schedule(nextDelay()); return; }
  polling = true;
  try {
    const q = new URLSearchParams({
      code: seat.code,
      since: String(version),
      playerId: seat.playerId || '',
    });
    const res = await getJSON(`/api/state?${q}`);
    misses = 0;
    const moved = (res.version ?? 0) !== version;
    version = res.version ?? version;
    if (moved || res.resync) {
      quiet = 0;
      listener({ state: res.state, events: res.events || [], version, resync: !!res.resync });
    } else {
      quiet += 1;
    }
  } catch (err) {
    misses = Math.min(misses + 1, 4);
    if (misses >= 2) listener({ connectionLost: true, detail: String(err.message || err) });
  } finally {
    polling = false;
    schedule(nextDelay());
  }
}
