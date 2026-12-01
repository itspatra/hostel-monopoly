// Room lifecycle and action dispatch, with no idea how it is being talked to.
//
// The websocket server (server/index.js) and the serverless functions (api/[...path].js)
// both go through here, so the rules and the room bookkeeping exist in exactly one place
// and cannot drift apart between the two ways of hosting the game.

import * as E from './game/engine.js';
import { BOARD, GROUPS, RAILROAD_RENT, UTILITY_MULTIPLIER } from './game/board.js';
import { CHANCE, CHEST } from './game/cards.js';
import { store, configProblem } from './store.js';

const LOG_MAX = 150;          // event batches kept for clients that fell behind
const PRESENCE_MS = 25000;    // no word from a polling client for this long = away

// No vowels and no look-alike characters, so codes are easy to read out loud.
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXYZ23456789';

let presenceMode = 'poll';
export function setPresenceMode(mode) { presenceMode = mode; }

const clean = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

// ---------------------------------------------------------------------------
// Static reference data the client renders the board from
// ---------------------------------------------------------------------------

export function boardData() {
  return {
    board: BOARD, groups: GROUPS,
    railroadRent: RAILROAD_RENT, utilityMultiplier: UTILITY_MULTIPLIER,
    tokens: E.TOKENS,
    cards: { chance: CHANCE.length, chest: CHEST.length },
    defaults: E.DEFAULT_OPTIONS,
  };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Mark a player as having been heard from just now. */
function seen(game, playerId) {
  const p = E.player(game, playerId);
  if (p) p.lastSeen = Date.now();
}

/**
 * When we are polling there are no sockets to tell us who left, so presence is simply
 * "did we hear from them recently". With a websocket the connect/disconnect events are
 * instant and exact, so those win.
 */
function applyPresence(game) {
  if (presenceMode === 'socket') return;
  const now = Date.now();
  for (const p of game.players) p.connected = now - (p.lastSeen || 0) < PRESENCE_MS;
}

function view(room) {
  applyPresence(room.game);
  return E.view(room.game);
}

/**
 * The little blurb shown on the entry screen for a game that has not started.
 * It is stored alongside the room so listing open games is one cheap lookup rather than
 * reading and decoding every room on the server.
 */
function lobbySummary(room) {
  const g = room.game;
  if (!g || g.phase !== 'lobby') return null;
  if (g.players.length === 0 || g.players.length >= 10) return null;
  return {
    players: g.players.length,
    host: g.players.find(p => p.id === g.hostId)?.name || '-',
    names: g.players.map(p => p.name),
    at: Date.now(),
  };
}

/**
 * The current state, plus everything that has happened since the caller's last version.
 * If they have fallen too far behind to replay, `resync` tells them to snap to the state
 * rather than animate a backlog.
 */
export async function getState(code, since, playerId) {
  const problem = configProblem();
  if (problem) return { error: problem };
  code = clean(code);

  const cur = await store().read(code);
  if (!cur) return { error: 'That game no longer exists.' };
  const { room, version } = cur;

  // A poll is also a heartbeat; persist it only now and then to avoid a write per poll.
  if (playerId) {
    const p = E.player(room.game, playerId);
    if (p && Date.now() - (p.lastSeen || 0) > PRESENCE_MS / 3) {
      p.lastSeen = Date.now();
      await store().write(code, room, version, lobbySummary(room)).catch(() => {});
    } else if (p) {
      p.lastSeen = Date.now();            // in-memory store shares the object anyway
    }
  }

  const log = room.log || [];
  const from = Number(since) || 0;
  if (!from) return { state: view(room), events: [], version, resync: true };

  const oldest = log.length ? log[0].v : version + 1;
  if (from < oldest - 1) return { state: view(room), events: [], version, resync: true };

  const events = [];
  for (const batch of log) if (batch.v > from) events.push(...batch.events);
  return { state: view(room), events, version };
}

export async function listOpen() {
  if (configProblem()) return [];
  const rows = await store().listLobbies();
  return rows
    .map(r => ({ ...r, age: Date.now() - (r.at || 0) }))
    .sort((a, b) => a.age - b.age)
    .slice(0, 12);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/**
 * Read, apply `fn`, write back — retrying if somebody else got there first.
 * Two players bidding in an auction land here at the same moment, so the write has to be a
 * compare-and-swap rather than a blind overwrite.
 */
async function mutate(code, fn) {
  const problem = configProblem();
  if (problem) return { error: problem };
  code = clean(code);

  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await store().read(code);
    if (!cur) return { error: 'That game no longer exists.' };
    const { room, version } = cur;

    let res;
    try {
      res = fn(room) || {};
    } catch (err) {
      console.error(`[${code}] action threw:`, err);
      return { error: 'Something went wrong with that move.' };
    }
    if (res.error) return res;

    const nextVersion = version + 1;
    const events = res.events || [];
    if (events.length) {
      room.log = [...(room.log || []), { v: nextVersion, events }].slice(-LOG_MAX);
    }
    room.updatedAt = Date.now();

    const w = await store().write(code, room, version, lobbySummary(room));
    if (w.ok) return { version: w.version, events, state: view(room), extra: res.extra };
  }
  return { error: 'The board is busy right now — try that again.' };
}

async function freshCode() {
  for (let i = 0; i < 200; i++) {
    let c = '';
    for (let k = 0; k < 5; k++)
      c += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    if (!(await store().exists(c))) return c;
  }
  throw new Error('Could not allocate a room code');
}

export async function createRoom({ name, tokenId, options }) {
  const problem = configProblem();
  if (problem) return { error: problem };

  const code = await freshCode();
  const game = E.createGame(code, options);
  const res = E.addPlayer(game, { name, tokenId });
  if (res.error) return { error: res.error };
  res.player.lastSeen = Date.now();

  const room = { game, log: [], updatedAt: Date.now() };
  const w = await store().write(code, room, 0, lobbySummary(room));
  if (!w.ok) return { error: 'Could not start a game just then. Try again.' };

  return { code, playerId: res.player.id, state: view(room), version: w.version };
}

export async function joinRoom({ code, name, tokenId }) {
  let playerId = null;
  const r = await mutate(code, (room) => {
    const res = E.addPlayer(room.game, { name, tokenId });
    if (res.error) return { error: res.error };
    res.player.lastSeen = Date.now();
    playerId = res.player.id;
    return { events: [{ type: 'joined', playerId, name: res.player.name }] };
  });
  if (r.error) {
    return { error: r.error === 'That game no longer exists.'
      ? 'No game with that code. Check the letters and try again.'
      : r.error };
  }
  return { code: clean(code), playerId, state: r.state, version: r.version };
}

export async function rejoin({ code, playerId }) {
  let ok = false;
  const r = await mutate(code, (room) => {
    const p = E.player(room.game, playerId);
    if (!p) return { error: 'That seat is not in this game any more.' };
    p.connected = true;
    p.lastSeen = Date.now();
    ok = true;
    return { events: [] };
  });
  if (r.error) return { error: r.error };
  return { code: clean(code), playerId, state: r.state, version: r.version, ok };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const n = (v) => Number(v);

/** Every move a player can make, as plain functions of (game, playerId, payload). */
const ACTIONS = {
  setToken:     (g, me, d) => E.setToken(g, me, d.tokenId),
  setOptions:   (g, me, d) => E.setOptions(g, me, d.options || {}),
  start:        (g, me) => E.startGame(g, me),

  roll:         (g, me) => E.roll(g, me),
  buy:          (g, me) => E.buy(g, me),
  declineBuy:   (g, me) => E.declineBuy(g, me),
  bid:          (g, me, d) => E.bid(g, me, d.amount),
  passBid:      (g, me) => E.passBid(g, me),
  endTurn:      (g, me) => E.endTurn(g, me),

  buildHouse:   (g, me, d) => E.buildHouse(g, me, n(d.pos)),
  buildHotel:   (g, me, d) => E.buildHotel(g, me, n(d.pos)),
  sellHouse:    (g, me, d) => E.sellHouse(g, me, n(d.pos)),
  sellHotel:    (g, me, d) => E.sellHotel(g, me, n(d.pos)),
  mortgage:     (g, me, d) => E.mortgage(g, me, n(d.pos)),
  unmortgage:   (g, me, d) => E.unmortgage(g, me, n(d.pos)),

  payJailFine:  (g, me) => E.payJailFine(g, me),
  useJailCard:  (g, me) => E.useJailCard(g, me),
  claimRent:    (g, me) => E.claimRent(g, me),
  bankrupt:     (g, me) => E.declareBankruptcy(g, me),
  forceEndTurn: (g, me) => E.forceEndTurn(g, me),

  proposeTrade: (g, me, d) => E.proposeTrade(g, me, d),
  respondTrade: (g, me, d) => E.respondTrade(g, me, d.tradeId, !!d.accept),
  cancelTrade:  (g, me, d) => E.cancelTrade(g, me, d.tradeId),

  // Chat rides the same event stream as everything else, so both transports deliver it
  // without any special handling.
  chat: (g, me, d) => {
    const text = String(d.text || '').slice(0, 200).trim();
    if (!text) return { events: [] };
    const p = E.player(g, me);
    if (!p) return { error: 'You are not in this game.' };
    return { events: [{ type: 'chat', from: p.name, text, t: Date.now() }] };
  },
};

export const isAction = (type) => Object.hasOwn(ACTIONS, type);

export async function act(code, playerId, type, payload = {}) {
  if (!isAction(type)) return { error: `Unknown action "${type}".` };
  return mutate(code, (room) => {
    if (!E.player(room.game, playerId)) return { error: 'You are not in this game.' };
    seen(room.game, playerId);
    return ACTIONS[type](room.game, playerId, payload) || {};
  });
}

/** Used by the websocket server when a socket drops. */
export async function markDisconnected(code, playerId) {
  return mutate(code, (room) => {
    const p = E.player(room.game, playerId);
    if (!p) return { error: 'gone' };
    p.connected = false;
    return { events: [] };
  });
}
