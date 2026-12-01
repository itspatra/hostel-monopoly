// Authoritative Monopoly game engine.
//
// The server owns all state. Clients send intents; the engine validates them against the
// official rules (docs/RULES.md) and returns an updated state plus an `events` list that the
// client uses to drive 3D animation and sound. Nothing is trusted from the client.

import {
  BOARD, GROUPS, RAILROADS, UTILITIES, RAILROAD_RENT, UTILITY_MULTIPLIER,
  GO, JAIL, FREE_PARKING, GO_TO_JAIL, TOTAL_HOUSES, TOTAL_HOTELS,
  space, mortgageValue, houseCost, isOwnable, nextRailroad, nextUtility,
} from './board.js';
import { CHANCE, CHEST, shuffled } from './cards.js';

// Ten clearly separated hues. A player's colour is also painted on the board to show what
// they own, so every one of these has to read against both cream card and dark green felt —
// which rules out the classic pewter greys and browns.
export const TOKENS = [
  { id: 'hat',        name: 'Top Hat',      color: '#1c7ed6' },   // blue
  { id: 'car',        name: 'Racecar',      color: '#e03131' },   // red
  { id: 'dog',        name: 'Scottie Dog',  color: '#f76707' },   // orange
  { id: 'ship',       name: 'Battleship',   color: '#0ca678' },   // green
  { id: 'boot',       name: 'Boot',         color: '#9c36b5' },   // purple
  { id: 'thimble',    name: 'Thimble',      color: '#15aabf' },   // cyan
  { id: 'barrow',     name: 'Wheelbarrow',  color: '#74b816' },   // lime
  { id: 'iron',       name: 'Iron',         color: '#525a62' },   // slate
  { id: 'cat',        name: 'Cat',          color: '#c2255c' },   // magenta
  { id: 'duck',       name: 'Rubber Duck',  color: '#fcc419' },   // yellow
];

export const DEFAULT_OPTIONS = {
  startingCash: 1500,
  goSalary: 200,
  auctionOnDecline: true,   // official
  evenBuild: true,          // official
  buildingShortage: true,   // official: 32 houses / 12 hotels
  mustClaimRent: false,     // official rule, but annoying online — off by default
  freeParkingPot: false,    // Hasbro explicitly discourages this
  doubleGoSalary: false,
  incomeTaxPercent: false,  // pre-2008: choose $200 or 10% of total worth
  roundLimit: 0,            // 0 = play to last player standing
};

let nextId = 1;
const uid = (p) => `${p}${nextId++}`;

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

export function createGame(code, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  return {
    code,
    phase: 'lobby',
    options: opts,
    players: [],
    hostId: null,
    turn: 0,
    round: 0,
    deeds: Object.fromEntries(
      BOARD.filter(s => s.price != null)
        .map(s => [s.pos, { owner: null, houses: 0, hotel: false, mortgaged: false }])
    ),
    bank: { houses: TOTAL_HOUSES, hotels: TOTAL_HOTELS },
    pot: 0,                       // free-parking pot (house rule)
    dice: [0, 0],
    doubles: 0,
    rolled: false,                // has the current player rolled this turn?
    chanceDeck: shuffled(CHANCE).map(c => c.id),
    chestDeck: shuffled(CHEST).map(c => c.id),
    // Get Out of Jail Free cards a player is holding, so they leave the deck entirely
    // until used or returned. Only two exist.
    jailOut: [],
    pending: null,                // { kind:'buy', pos } | { kind:'rentClaim', ... }
    auction: null,
    auctionQueue: [],
    pendingAfterAuction: null,    // how to resume the turn once the queue drains
    debt: null,                   // { debtorId, creditorId|null, creditors?, amount, reason }
    trades: [],
    log: [],
    winner: null,
    startedAt: null,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const card = (id) => CHANCE.find(c => c.id === id) || CHEST.find(c => c.id === id);

export const player = (g, id) => g.players.find(p => p.id === id) || null;
export const current = (g) => g.players[g.turn] || null;
const alive = (g) => g.players.filter(p => !p.bankrupt);

function logLine(g, text, tone = 'info') {
  g.log.push({ t: Date.now(), text, tone });
  if (g.log.length > 400) g.log.shift();
}

/** All positions owned by a player. */
function owned(g, pid) {
  return Object.keys(g.deeds).map(Number).filter(p => g.deeds[p].owner === pid);
}

/**
 * Does `pid` hold every street in `group`?
 * Mortgaged properties still count — the rulebook allows the raised rent level to be
 * collected on the unmortgaged streets of a set (docs/RULES.md §9).
 */
function ownsGroup(g, pid, group) {
  return GROUPS[group].members.every(p => g.deeds[p].owner === pid);
}

const countType = (g, pid, type) =>
  BOARD.filter(s => s.type === type && g.deeds[s.pos]?.owner === pid).length;

/** Total houses and hotels a player has on the board. */
function buildings(g, pid) {
  let houses = 0, hotels = 0;
  for (const p of owned(g, pid)) {
    const d = g.deeds[p];
    if (d.hotel) hotels++; else houses += d.houses;
  }
  return { houses, hotels };
}

/** Official "total worth": cash + printed prices + building cost, mortgaged at mortgage value. */
export function netWorth(g, pid) {
  const p = player(g, pid);
  if (!p) return 0;
  let w = p.cash;
  for (const pos of owned(g, pid)) {
    const d = g.deeds[pos];
    w += d.mortgaged ? mortgageValue(pos) : space(pos).price;
    w += (d.hotel ? 5 : d.houses) * houseCost(pos);
  }
  return w;
}

/**
 * How much a player could *actually* raise on top of their cash, by selling buildings and
 * mortgaging property. This is simulated rather than summed, because the official rules make
 * some value temporarily unreachable: a hotel can only be sold if the Bank has 4 houses to
 * hand back, and a street cannot be mortgaged while anything in its colour set is built on.
 * Getting this wrong means a player is told they can still pay when they cannot — which
 * wedges the game.
 */
function liquidatable(g, pid) {
  const bank = { ...g.bank };
  const deeds = {};
  for (const pos of owned(g, pid)) deeds[pos] = { ...g.deeds[pos] };
  const positions = Object.keys(deeds).map(Number);
  let raised = 0;
  let progress = true;

  const level = (pos) => (deeds[pos].hotel ? 5 : deeds[pos].houses);

  while (progress) {
    progress = false;

    // Sell one building wherever the rules currently allow it. Even-sell means only the
    // tallest street in a set may be reduced, and a hotel is taller than four houses — so
    // a hotel the Bank cannot break up locks the whole colour set.
    for (const pos of positions) {
      const sp = space(pos);
      if (!sp.group) continue;
      const members = GROUPS[sp.group].members;
      if (!members.every(m => deeds[m] != null)) continue;   // buildings need the full set
      const maxLv = Math.max(...members.map(level));
      if (maxLv === 0) continue;
      if (g.options.evenBuild && level(pos) !== maxLv) continue;

      if (deeds[pos].hotel) {
        if (g.options.buildingShortage && bank.houses < 4) continue;
        deeds[pos].hotel = false; deeds[pos].houses = 4;
        bank.hotels += 1; bank.houses -= 4;
      } else if (deeds[pos].houses > 0) {
        deeds[pos].houses -= 1; bank.houses += 1;
      } else continue;

      raised += houseCost(pos) / 2;
      progress = true;
    }

    // Mortgage anything with no buildings left in its colour set.
    for (const pos of positions) {
      const d = deeds[pos];
      if (d.mortgaged) continue;
      const sp = space(pos);
      if (sp.group && GROUPS[sp.group].members.some(m => deeds[m]?.hotel || deeds[m]?.houses > 0))
        continue;
      d.mortgaged = true;
      raised += mortgageValue(pos);
      progress = true;
    }
  }
  return raised;
}

function rentFor(g, pos, diceSum, forcedMultiplier = null) {
  const d = g.deeds[pos], s = space(pos);
  if (!d || !d.owner || d.mortgaged) return 0;

  if (s.type === 'street') {
    if (d.hotel) return s.rent[5];
    if (d.houses > 0) return s.rent[d.houses];
    return ownsGroup(g, d.owner, s.group) ? s.rent[0] * 2 : s.rent[0];
  }
  if (s.type === 'railroad') {
    const base = RAILROAD_RENT[countType(g, d.owner, 'railroad')] || 0;
    return forcedMultiplier === 'rail2x' ? base * 2 : base;
  }
  if (s.type === 'utility') {
    if (forcedMultiplier === 'util10x') return diceSum * 10;
    const mult = UTILITY_MULTIPLIER[countType(g, d.owner, 'utility')] || 0;
    return mult * diceSum;
  }
  return 0;
}

export function rentPreview(g, pos) {
  const s = space(pos);
  if (s.type === 'utility') {
    const n = countType(g, g.deeds[pos].owner, 'utility');
    return { perDice: UTILITY_MULTIPLIER[n] || 0 };
  }
  return { amount: rentFor(g, pos, 7) };
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

export function addPlayer(g, { name, tokenId }) {
  if (g.phase !== 'lobby') return { error: 'The game has already started.' };
  if (g.players.length >= 10) return { error: 'This room is full (10 players max).' };
  const clean = String(name || '').trim().slice(0, 16) || `Player ${g.players.length + 1}`;
  if (g.players.some(p => p.name.toLowerCase() === clean.toLowerCase()))
    return { error: 'That name is taken.' };

  const taken = new Set(g.players.map(p => p.token));
  const token = (tokenId && !taken.has(tokenId))
    ? tokenId
    : TOKENS.find(t => !taken.has(t.id))?.id;

  const p = {
    id: uid('p'), name: clean, token,
    cash: g.options.startingCash,
    pos: 0, inJail: false, jailTurns: 0, jailCards: 0,
    bankrupt: false, connected: true, ready: false,
  };
  g.players.push(p);
  if (!g.hostId) g.hostId = p.id;
  logLine(g, `${p.name} joined.`);
  return { player: p };
}

export function setToken(g, pid, tokenId) {
  if (g.phase !== 'lobby') return { error: 'Too late to change token.' };
  if (!TOKENS.some(t => t.id === tokenId)) return { error: 'Unknown token.' };
  if (g.players.some(p => p.id !== pid && p.token === tokenId))
    return { error: 'Someone already picked that one.' };
  player(g, pid).token = tokenId;
  return {};
}

export function setOptions(g, pid, patch) {
  if (pid !== g.hostId) return { error: 'Only the host can change the rules.' };
  if (g.phase !== 'lobby') return { error: 'The game has started.' };
  const allowed = Object.keys(DEFAULT_OPTIONS);
  for (const [k, v] of Object.entries(patch)) {
    if (!allowed.includes(k)) continue;
    if (k === 'startingCash') g.options[k] = Math.max(500, Math.min(5000, Math.round(v / 50) * 50));
    else if (k === 'goSalary') g.options[k] = Math.max(0, Math.min(1000, Math.round(v / 50) * 50));
    else if (k === 'roundLimit') g.options[k] = Math.max(0, Math.min(200, Math.round(v)));
    else g.options[k] = !!v;
  }
  if (g.options.startingCash) for (const p of g.players) p.cash = g.options.startingCash;
  return {};
}

export function startGame(g, pid) {
  if (pid !== g.hostId) return { error: 'Only the host can start the game.' };
  if (g.phase !== 'lobby') return { error: 'Already started.' };
  if (g.players.length < 2) return { error: 'You need at least 2 players.' };

  // Official: "Each player rolls both dice. The highest roller starts, and play moves to the left."
  const rolls = g.players.map(p => ({
    id: p.id, name: p.name, roll: d6() + d6(),
  }));
  let best = rolls[0];
  for (const r of rolls) if (r.roll > best.roll) best = r;

  g.turn = g.players.findIndex(p => p.id === best.id);
  g.phase = 'preroll';
  g.rolled = false;
  g.doubles = 0;
  g.round = 1;
  g.startedAt = Date.now();
  for (const p of g.players) p.cash = g.options.startingCash;

  logLine(g, `Roll-off: ${rolls.map(r => `${r.name} ${r.roll}`).join(', ')}.`);
  logLine(g, `${best.name} rolled highest and goes first.`, 'good');
  return { events: [{ type: 'rolloff', rolls, firstId: best.id }] };
}

// ---------------------------------------------------------------------------
// Dice & movement
// ---------------------------------------------------------------------------

const d6 = () => 1 + Math.floor(Math.random() * 6);
const diceSeed = () => (Math.random() * 0x7fffffff) | 0;

export function roll(g, pid) {
  const p = current(g);
  if (!p || p.id !== pid) return { error: 'Not your turn.' };
  if (g.phase !== 'preroll') return { error: 'You cannot roll right now.' };
  if (g.rolled) return { error: 'You have already rolled.' };

  const a = d6(), b = d6();
  g.dice = [a, b];
  const sum = a + b;
  const isDouble = a === b;
  // The seed travels with the roll so every player's board tumbles the dice the same way,
  // not just to the same numbers.
  const events = [{ type: 'dice', dice: [a, b], playerId: p.id, seed: diceSeed() }];

  // --- In jail -------------------------------------------------------------
  if (p.inJail) {
    g.rolled = true;
    if (isDouble) {
      p.inJail = false; p.jailTurns = 0;
      logLine(g, `${p.name} rolled a double (${a}+${b}) and is out of Jail.`, 'good');
      events.push({ type: 'outofjail', playerId: p.id, by: 'doubles' });
      // Escaping by doubles does NOT grant another turn.
      g.doubles = 0;
      return { events: [...events, ...advance(g, p, sum, true)] };
    }
    p.jailTurns += 1;
    if (p.jailTurns >= 3) {
      logLine(g, `${p.name} failed to roll doubles three times — must pay the $50 fine.`);
      const r = charge(g, p, 50, null, 'Jail fine (third failed attempt)');
      if (r.debt) {
        // They still owe the fine; the move happens once it is settled.
        g.pending = { kind: 'jailExitMove', steps: sum };
        return { events };
      }
      p.inJail = false; p.jailTurns = 0;
      events.push({ type: 'outofjail', playerId: p.id, by: 'fine' });
      return { events: [...events, ...advance(g, p, sum, true)] };
    }
    logLine(g, `${p.name} rolled ${a}+${b} — still in Jail (attempt ${p.jailTurns} of 3).`);
    g.phase = 'turnend';
    return { events };
  }

  // --- Three doubles in a row -> Jail -------------------------------------
  if (isDouble) {
    g.doubles += 1;
    if (g.doubles === 3) {
      g.rolled = true;
      logLine(g, `${p.name} rolled doubles three times in a row — straight to Jail!`, 'bad');
      events.push({ type: 'speeding', playerId: p.id });
      sendToJail(g, p);
      g.phase = 'turnend';
      return { events };
    }
  } else {
    g.doubles = 0;
  }

  g.rolled = true;
  return { events: [...events, ...advance(g, p, sum, false)] };
}

/** Move `steps` forward, paying GO salary, then resolve the landing square. */
function advance(g, p, steps, endsTurn) {
  const from = p.pos;
  const to = (from + steps) % 40;
  const passedGo = from + steps >= 40;
  const ev = [{ type: 'move', playerId: p.id, from, to, steps, path: pathOf(from, steps) }];
  p.pos = to;
  if (passedGo) ev.push(...payGoSalary(g, p, to));
  ev.push(...land(g, p, steps, null, endsTurn));
  return ev;
}

function pathOf(from, steps) {
  const path = [];
  for (let i = 1; i <= steps; i++) path.push((from + i) % 40);
  return path;
}

function payGoSalary(g, p, landedOn) {
  let amt = g.options.goSalary;
  if (landedOn === GO && g.options.doubleGoSalary) amt *= 2;
  p.cash += amt;
  logLine(g, `${p.name} passed GO and collected $${amt}.`, 'good');
  return [{ type: 'cash', playerId: p.id, amount: amt, reason: 'GO salary' }];
}

/** Move to an absolute square, optionally paying GO salary if GO is passed going forward. */
function jumpTo(g, p, target, goSalary, note) {
  const from = p.pos;
  const steps = ((target - from) + 40) % 40 || 40;
  const ev = [{ type: 'move', playerId: p.id, from, to: target, steps, path: pathOf(from, steps), note }];
  p.pos = target;
  if (goSalary && target < from) ev.push(...payGoSalary(g, p, target));
  return ev;
}

function sendToJail(g, p) {
  p.pos = JAIL; p.inJail = true; p.jailTurns = 0;
  g.doubles = 0;
  logLine(g, `${p.name} is in Jail.`, 'bad');
  return [{ type: 'tojail', playerId: p.id }];
}

// ---------------------------------------------------------------------------
// Landing on a square
// ---------------------------------------------------------------------------

function land(g, p, diceSum, forcedMultiplier, endsTurn) {
  const s = space(p.pos);
  const ev = [{ type: 'land', playerId: p.id, pos: p.pos, name: s.name }];
  const finish = () => {
    if (g.phase === 'debt' || g.phase === 'auction' || g.phase === 'await_buy' ||
        g.phase === 'gameover') return [];
    g.phase = (endsTurn || g.doubles === 0) ? 'turnend' : 'preroll';
    if (!endsTurn && g.doubles > 0) g.rolled = false;
    return [];
  };

  switch (s.type) {
    case 'go':
      logLine(g, `${p.name} landed on GO.`);
      break;

    case 'jail':
      logLine(g, `${p.name} is just visiting the Jail.`);
      break;

    case 'parking': {
      if (g.options.freeParkingPot && g.pot > 0) {
        p.cash += g.pot;
        logLine(g, `${p.name} landed on Free Parking and scooped the $${g.pot} pot!`, 'good');
        ev.push({ type: 'cash', playerId: p.id, amount: g.pot, reason: 'Free Parking pot' });
        g.pot = 0;
      } else {
        logLine(g, `${p.name} is resting on Free Parking. Nothing happens.`);
      }
      break;
    }

    case 'gotojail':
      ev.push(...sendToJail(g, p));
      g.phase = 'turnend';
      return ev;

    case 'tax': {
      let amount = s.amount;
      if (s.taxKind === 'income' && g.options.incomeTaxPercent) {
        amount = Math.min(200, Math.round(netWorth(g, p.id) * 0.10));
      }
      logLine(g, `${p.name} paid $${amount} ${s.name}.`, 'bad');
      const r = charge(g, p, amount, null, s.name);
      ev.push(...r.events);
      if (r.debt) return ev;
      break;
    }

    case 'chance':
    case 'chest': {
      const deckKey = s.type === 'chance' ? 'chanceDeck' : 'chestDeck';
      const id = g[deckKey].shift();
      const c = card(id);
      // A kept card leaves the pile; everything else goes to the bottom.
      if (c.act.kind === 'jailFree') g.jailOut.push({ deck: deckKey, id });
      else g[deckKey].push(id);
      logLine(g, `${p.name} drew ${s.type === 'chance' ? 'Chance' : 'Community Chest'}: "${c.text}"`);
      ev.push({ type: 'card', playerId: p.id, deck: s.type, id, text: c.text });
      const r = applyCard(g, p, c, diceSum);
      ev.push(...r);
      if (g.phase === 'debt' || g.phase === 'await_buy' || g.phase === 'gameover') return ev;
      break;
    }

    case 'street':
    case 'railroad':
    case 'utility': {
      const d = g.deeds[p.pos];
      if (!d.owner) {
        if (p.cash >= s.price || g.options.auctionOnDecline) {
          g.phase = 'await_buy';
          g.pending = { kind: 'buy', pos: p.pos, playerId: p.id, endsTurn };
          ev.push({ type: 'offer', playerId: p.id, pos: p.pos, price: s.price });
          return ev;
        }
        logLine(g, `${p.name} cannot afford ${s.name}.`);
        break;
      }
      if (d.owner === p.id) {
        logLine(g, `${p.name} landed on their own ${s.name}.`);
        break;
      }
      if (d.mortgaged) {
        logLine(g, `${s.name} is mortgaged — no rent is due.`);
        break;
      }
      // Utility reached by card: throw dice fresh and pay 10x.
      let sum = diceSum;
      if (forcedMultiplier === 'util10x') {
        const a = d6(), b = d6();
        g.dice = [a, b]; sum = a + b;
        ev.push({ type: 'dice', dice: [a, b], playerId: p.id, reason: 'utility rent', seed: diceSeed() });
      }
      const amount = rentFor(g, p.pos, sum, forcedMultiplier);
      const ownerP = player(g, d.owner);
      if (g.options.mustClaimRent) {
        g.pending = { kind: 'rentClaim', pos: p.pos, from: p.id, to: d.owner, amount };
        logLine(g, `${ownerP.name} must claim $${amount} rent before the next roll.`);
        ev.push({ type: 'rentclaim', pos: p.pos, ownerId: d.owner, debtorId: p.id, amount });
      } else {
        logLine(g, `${p.name} paid $${amount} rent to ${ownerP.name} for ${s.name}.`, 'bad');
        const r = charge(g, p, amount, d.owner, `Rent on ${s.name}`);
        ev.push({ type: 'rent', pos: p.pos, ownerId: d.owner, debtorId: p.id, amount });
        ev.push(...r.events);
        if (r.debt) return ev;
      }
      break;
    }
  }
  finish();
  return ev;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

function applyCard(g, p, c, diceSum) {
  const a = c.act;
  const ev = [];
  switch (a.kind) {
    case 'money': {
      if (a.amount >= 0) {
        p.cash += a.amount;
        ev.push({ type: 'cash', playerId: p.id, amount: a.amount, reason: c.text });
      } else {
        const r = charge(g, p, -a.amount, null, c.text);
        ev.push(...r.events);
      }
      return ev;
    }
    case 'moveTo': {
      ev.push(...jumpTo(g, p, a.pos, a.goSalary, c.text));
      ev.push(...land(g, p, diceSum, null, false));
      return ev;
    }
    case 'moveBy': {
      const target = ((p.pos + a.delta) % 40 + 40) % 40;
      ev.push({ type: 'move', playerId: p.id, from: p.pos, to: target, steps: a.delta, path: [target], note: c.text });
      p.pos = target;                      // never pays GO salary
      ev.push(...land(g, p, diceSum, null, false));
      return ev;
    }
    case 'nearestRail': {
      ev.push(...jumpTo(g, p, nextRailroad(p.pos), true, c.text));
      ev.push(...land(g, p, diceSum, 'rail2x', false));
      return ev;
    }
    case 'nearestUtil': {
      ev.push(...jumpTo(g, p, nextUtility(p.pos), true, c.text));
      ev.push(...land(g, p, diceSum, 'util10x', false));
      return ev;
    }
    case 'goToJail':
      return sendToJail(g, p);

    case 'jailFree':
      p.jailCards += 1;
      logLine(g, `${p.name} keeps a Get Out of Jail Free card.`, 'good');
      return [{ type: 'jailcard', playerId: p.id, count: p.jailCards }];

    case 'repairs': {
      const b = buildings(g, p.id);
      const total = b.houses * a.perHouse + b.hotels * a.perHotel;
      if (total === 0) { logLine(g, `${p.name} owns no buildings — nothing to pay.`); return []; }
      logLine(g, `${p.name} owes $${total} for repairs (${b.houses} houses, ${b.hotels} hotels).`, 'bad');
      const r = charge(g, p, total, null, c.text);
      return r.events;
    }
    case 'payEach': {
      const others = alive(g).filter(o => o.id !== p.id);
      const total = a.amount * others.length;
      if (p.cash >= total) {
        p.cash -= total;
        for (const o of others) o.cash += a.amount;
        logLine(g, `${p.name} paid $${a.amount} to each of ${others.length} players.`, 'bad');
        return [{ type: 'cash', playerId: p.id, amount: -total, reason: c.text },
                ...others.map(o => ({ type: 'cash', playerId: o.id, amount: a.amount, reason: c.text }))];
      }
      // Can't cover it: enter debt owed to all of them.
      g.phase = 'debt';
      g.debt = { debtorId: p.id, creditorId: null, creditors: others.map(o => o.id),
                 amount: total, reason: c.text };
      logLine(g, `${p.name} owes $${total} and must raise money.`, 'bad');
      return [{ type: 'debt', playerId: p.id, amount: total, reason: c.text }];
    }
    case 'collectEach': {
      // Deviation: a player with less than the full amount pays what cash they have.
      // (Only the $10 birthday card uses this, so a shortfall is negligible and this
      // avoids suspending the turn for a non-active player. See docs/RULES.md.)
      const others = alive(g).filter(o => o.id !== p.id);
      const ev2 = [];
      let got = 0;
      for (const o of others) {
        const take = Math.min(o.cash, a.amount);
        o.cash -= take; got += take;
        ev2.push({ type: 'cash', playerId: o.id, amount: -take, reason: c.text });
        if (take < a.amount) logLine(g, `${o.name} could only pay $${take}.`);
      }
      p.cash += got;
      logLine(g, `${p.name} collected $${got} from the other players.`, 'good');
      ev2.push({ type: 'cash', playerId: p.id, amount: got, reason: c.text });
      return ev2;
    }
  }
  return ev;
}

// ---------------------------------------------------------------------------
// Money, debt, bankruptcy
// ---------------------------------------------------------------------------

/** Take `amount` from p, paying `creditorId` (or the Bank if null). Enters DEBT if short. */
function charge(g, p, amount, creditorId, reason) {
  if (amount <= 0) return { events: [], debt: false };
  if (p.cash >= amount) {
    p.cash -= amount;
    if (creditorId) player(g, creditorId).cash += amount;
    else if (g.options.freeParkingPot) g.pot += amount;
    return {
      events: [
        { type: 'cash', playerId: p.id, amount: -amount, reason },
        ...(creditorId ? [{ type: 'cash', playerId: creditorId, amount, reason }] : []),
      ],
      debt: false,
    };
  }
  g.phase = 'debt';
  g.debt = { debtorId: p.id, creditorId: creditorId || null, amount, reason };
  logLine(g, `${p.name} owes $${amount} (${reason}) and must raise money or go bankrupt.`, 'bad');
  return { events: [{ type: 'debt', playerId: p.id, amount, reason, creditorId: creditorId || null }], debt: true };
}

/** Put one held Get Out of Jail Free card back at the bottom of its own pile. */
function returnJailCard(g) {
  const e = g.jailOut.pop();
  if (e) g[e.deck].push(e.id);
}

/** Try to settle an outstanding debt from cash on hand. */
function trySettle(g) {
  if (!g.debt) return [];
  const p = player(g, g.debt.debtorId);
  if (!p || p.cash < g.debt.amount) return [];
  const { amount, creditorId, creditors, reason } = g.debt;
  p.cash -= amount;
  const ev = [{ type: 'cash', playerId: p.id, amount: -amount, reason }];
  if (creditors?.length) {
    const each = amount / creditors.length;
    for (const cid of creditors) {
      player(g, cid).cash += each;
      ev.push({ type: 'cash', playerId: cid, amount: each, reason });
    }
  } else if (creditorId) {
    player(g, creditorId).cash += amount;
    ev.push({ type: 'cash', playerId: creditorId, amount, reason });
  } else if (g.options.freeParkingPot) {
    g.pot += amount;
  }
  logLine(g, `${p.name} settled the $${amount} debt.`, 'good');
  g.debt = null;
  // Clear the debt phase *before* resolving anything else: land() refuses to advance the
  // turn while the phase still reads 'debt', which would wedge the game.
  g.phase = g.rolled ? 'turnend' : 'preroll';

  // A jail fine the player could not afford held back their move; make it now.
  if (g.pending?.kind === 'jailExitMove') {
    const steps = g.pending.steps;
    g.pending = null;
    p.inJail = false; p.jailTurns = 0;
    ev.push({ type: 'outofjail', playerId: p.id, by: 'fine' });
    ev.push(...advance(g, p, steps, true));
  }
  return ev;
}

export function declareBankruptcy(g, pid) {
  const p = player(g, pid);
  if (!p || p.bankrupt) return { error: 'Not in the game.' };
  if (!g.debt || g.debt.debtorId !== pid) return { error: 'You have no debt to resolve.' };
  // Official: you only go bankrupt once you genuinely cannot raise the money.
  if (p.cash + liquidatable(g, pid) >= g.debt.amount)
    return { error: 'You can still raise the money by selling buildings or mortgaging property.' };

  const ev = [];
  const { creditorId, creditors } = g.debt;
  p.bankrupt = true;
  logLine(g, `${p.name} is bankrupt and out of the game.`, 'bad');
  ev.push({ type: 'bankrupt', playerId: p.id, creditorId: creditorId || null });

  if (creditorId) {
    // --- Owing another player: hand over everything, mortgages included ---
    const c = player(g, creditorId);
    c.cash += p.cash;
    ev.push({ type: 'cash', playerId: c.id, amount: p.cash, reason: `${p.name}'s estate` });
    p.cash = 0;
    c.jailCards += p.jailCards; p.jailCards = 0;
    for (const pos of owned(g, pid)) {
      // Buildings cannot transfer; they go back to the Bank at no charge.
      const d = g.deeds[pos];
      if (d.hotel) { g.bank.hotels++; d.hotel = false; }
      g.bank.houses += d.houses; d.houses = 0;
      d.owner = creditorId;
    }
    logLine(g, `${c.name} inherited ${p.name}'s entire estate.`);
  } else {
    // --- Owing the Bank: mortgages cancelled, everything auctioned ---
    const cash = p.cash;
    if (creditors?.length && cash > 0) {
      const each = cash / creditors.length;
      for (const cid of creditors) {
        player(g, cid).cash += each;
        ev.push({ type: 'cash', playerId: cid, amount: each, reason: `${p.name}'s estate` });
      }
    }
    p.cash = 0;
    // "Return any Get Out of Jail Free cards to the bottom of the pile."
    for (let i = 0; i < p.jailCards; i++) returnJailCard(g);
    p.jailCards = 0;
    const queue = [];
    for (const pos of owned(g, pid)) {
      const d = g.deeds[pos];
      if (d.hotel) { g.bank.hotels++; d.hotel = false; }
      g.bank.houses += d.houses; d.houses = 0;
      d.owner = null; d.mortgaged = false;             // "Any mortgages are canceled."
      queue.push(pos);
    }
    g.auctionQueue = queue;
    logLine(g, `${p.name}'s ${queue.length} properties return to the Bank and will be auctioned.`);
  }

  g.debt = null;
  g.pending = null;

  if (checkGameOver(g, ev)) return { events: ev };
  if (g.auctionQueue.length) { ev.push(...openNextAuction(g)); return { events: ev }; }
  // The bankrupt player's turn (if it was theirs) is over.
  ev.push(...nextTurn(g, true));
  return { events: ev };
}

function checkGameOver(g, ev) {
  const left = alive(g);
  if (left.length <= 1) {
    g.phase = 'gameover';
    g.winner = left[0]?.id ?? null;
    g.auctionQueue = [];
    g.auction = null;
    if (left[0]) logLine(g, `${left[0].name} wins the game!`, 'good');
    ev.push({ type: 'gameover', winnerId: g.winner });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Buying / auctions
// ---------------------------------------------------------------------------

export function buy(g, pid) {
  if (g.phase !== 'await_buy' || g.pending?.kind !== 'buy') return { error: 'Nothing to buy.' };
  if (g.pending.playerId !== pid) return { error: 'Not your decision.' };
  const p = player(g, pid), pos = g.pending.pos, s = space(pos);
  if (p.cash < s.price) return { error: `You need $${s.price} and have $${p.cash}.` };

  p.cash -= s.price;
  g.deeds[pos].owner = pid;
  logLine(g, `${p.name} bought ${s.name} for $${s.price}.`, 'good');
  const ev = [{ type: 'bought', playerId: pid, pos, price: s.price },
              { type: 'cash', playerId: pid, amount: -s.price, reason: `Bought ${s.name}` }];
  const endsTurn = g.pending.endsTurn;
  g.pending = null;
  ev.push(...afterLanding(g, endsTurn));
  return { events: ev };
}

export function declineBuy(g, pid) {
  if (g.phase !== 'await_buy' || g.pending?.kind !== 'buy') return { error: 'Nothing to decline.' };
  if (g.pending.playerId !== pid) return { error: 'Not your decision.' };
  const pos = g.pending.pos, endsTurn = g.pending.endsTurn;
  g.pending = null;

  if (!g.options.auctionOnDecline) {
    logLine(g, `${player(g, pid).name} passed on ${space(pos).name}.`);
    return { events: afterLanding(g, endsTurn) };
  }
  logLine(g, `${player(g, pid).name} declined ${space(pos).name} — it goes to auction.`);
  g.auctionQueue = [pos];
  g.pendingAfterAuction = { endsTurn };
  return { events: openNextAuction(g) };
}

/** Resume normal flow after a landing resolved. */
function afterLanding(g, endsTurn) {
  if (g.phase === 'debt' || g.phase === 'gameover') return [];
  if (endsTurn || g.doubles === 0) { g.phase = 'turnend'; return []; }
  g.phase = 'preroll'; g.rolled = false;
  return [];
}

function openNextAuction(g) {
  if (g.phase === 'gameover') { g.auction = null; g.auctionQueue = []; return []; }
  const pos = g.auctionQueue.shift();
  if (pos == null) {
    g.auction = null;
    const after = g.pendingAfterAuction; g.pendingAfterAuction = null;
    if (after) return afterLanding(g, after.endsTurn);
    return nextTurn(g, true);
  }
  const bidders = alive(g).map(p => p.id);
  if (bidders.length === 0) { g.auction = null; return openNextAuction(g); }
  // Bidding opens with the player whose turn it is, then passes left.
  const startIdx = Math.max(0, bidders.indexOf(current(g)?.id));
  g.phase = 'auction';
  g.auction = {
    pos, highBid: 0, highBidder: null,
    bidders, passed: [], turnIdx: startIdx, minBid: 10,
  };
  logLine(g, `Auction: ${space(pos).name}. Bidding starts at $10.`);
  return [{ type: 'auctionopen', pos, minBid: 10 }];
}

function auctionActive(g) {
  return g.auction.bidders.filter(id => !g.auction.passed.includes(id) && !player(g, id).bankrupt);
}

function auctionAdvance(g) {
  const a = g.auction;
  const act = auctionActive(g);
  for (let i = 0; i < a.bidders.length; i++) {
    a.turnIdx = (a.turnIdx + 1) % a.bidders.length;
    const id = a.bidders[a.turnIdx];
    if (act.includes(id)) return id;
  }
  return null;
}

export function auctionBidder(g) {
  if (!g.auction) return null;
  return g.auction.bidders[g.auction.turnIdx] ?? null;
}

export function bid(g, pid, amount) {
  if (g.phase !== 'auction' || !g.auction) return { error: 'No auction running.' };
  const a = g.auction;
  if (auctionBidder(g) !== pid) return { error: 'Wait for your turn to bid.' };
  const p = player(g, pid);
  amount = Math.floor(Number(amount) || 0);
  const floor = a.highBidder ? a.highBid + 1 : a.minBid;
  if (amount < floor) return { error: `The minimum bid is $${floor}.` };
  if (amount > p.cash) return { error: `You only have $${p.cash}.` };

  a.highBid = amount; a.highBidder = pid;
  logLine(g, `${p.name} bid $${amount} for ${space(a.pos).name}.`);
  const ev = [{ type: 'bid', playerId: pid, amount, pos: a.pos }];

  if (auctionActive(g).length === 1) return { events: [...ev, ...closeAuction(g)] };
  auctionAdvance(g);
  return { events: ev };
}

export function passBid(g, pid) {
  if (g.phase !== 'auction' || !g.auction) return { error: 'No auction running.' };
  const a = g.auction;
  if (auctionBidder(g) !== pid) return { error: 'Not your turn to bid.' };
  if (!a.passed.includes(pid)) a.passed.push(pid);
  logLine(g, `${player(g, pid).name} passed.`);
  const ev = [{ type: 'pass', playerId: pid }];

  const act = auctionActive(g);
  if (act.length === 0 || (act.length === 1 && a.highBidder)) {
    return { events: [...ev, ...closeAuction(g)] };
  }
  auctionAdvance(g);
  return { events: ev };
}

function closeAuction(g) {
  const a = g.auction;
  const pos = a.pos, s = space(pos);
  const ev = [];
  if (a.highBidder) {
    const w = player(g, a.highBidder);
    w.cash -= a.highBid;
    g.deeds[pos].owner = w.id;
    logLine(g, `${w.name} won ${s.name} at auction for $${a.highBid}.`, 'good');
    ev.push({ type: 'auctionwon', playerId: w.id, pos, amount: a.highBid },
            { type: 'cash', playerId: w.id, amount: -a.highBid, reason: `Auction: ${s.name}` });
  } else {
    logLine(g, `Nobody bid on ${s.name}. It stays unowned.`);
    ev.push({ type: 'auctionnone', pos });
  }
  g.auction = null;
  return [...ev, ...openNextAuction(g)];
}

// ---------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------

/** Official: houses may be bought at any time, not only on your turn. */
export function buildHouse(g, pid, pos) {
  const p = player(g, pid), d = g.deeds[pos], s = space(pos);
  if (!p || p.bankrupt) return { error: 'Not in the game.' };
  if (!d || s.type !== 'street') return { error: 'You can only build on streets.' };
  if (d.owner !== pid) return { error: 'You do not own that street.' };
  if (!ownsGroup(g, pid, s.group)) return { error: `You need the whole ${GROUPS[s.group].name} set first.` };
  if (GROUPS[s.group].members.some(m => g.deeds[m].mortgaged))
    return { error: 'You cannot build while any street in the set is mortgaged.' };
  if (d.hotel) return { error: 'That street already has a hotel.' };
  if (d.houses >= 4) return { error: 'Build a hotel instead — 4 houses is the maximum.' };

  if (g.options.evenBuild) {
    const min = Math.min(...GROUPS[s.group].members.map(m =>
      g.deeds[m].hotel ? 5 : g.deeds[m].houses));
    if (d.houses > min) return { error: 'Build evenly — the other streets in the set need a house first.' };
  }
  if (g.options.buildingShortage && g.bank.houses < 1)
    return { error: 'The Bank has no houses left. Someone must sell one first.' };

  const cost = houseCost(pos);
  if (p.cash < cost) return { error: `A house costs $${cost}; you have $${p.cash}.` };

  p.cash -= cost; d.houses += 1; g.bank.houses -= 1;
  logLine(g, `${p.name} built a house on ${s.name} for $${cost}.`, 'good');
  const ev = [{ type: 'build', playerId: pid, pos, houses: d.houses, hotel: false },
              { type: 'cash', playerId: pid, amount: -cost, reason: `House on ${s.name}` }];
  ev.push(...trySettle(g));
  return { events: ev };
}

export function buildHotel(g, pid, pos) {
  const p = player(g, pid), d = g.deeds[pos], s = space(pos);
  if (!p || p.bankrupt) return { error: 'Not in the game.' };
  if (!d || s.type !== 'street') return { error: 'You can only build on streets.' };
  if (d.owner !== pid) return { error: 'You do not own that street.' };
  if (d.hotel) return { error: 'That street already has a hotel.' };
  if (!ownsGroup(g, pid, s.group)) return { error: `You need the whole ${GROUPS[s.group].name} set first.` };
  if (GROUPS[s.group].members.some(m => g.deeds[m].mortgaged))
    return { error: 'You cannot build while any street in the set is mortgaged.' };
  if (!GROUPS[s.group].members.every(m => g.deeds[m].hotel || g.deeds[m].houses === 4))
    return { error: 'Every street in the set needs 4 houses before any hotel.' };
  if (d.houses !== 4) return { error: 'That street needs 4 houses first.' };
  if (g.options.buildingShortage && g.bank.hotels < 1)
    return { error: 'The Bank has no hotels left.' };

  const cost = houseCost(pos);
  if (p.cash < cost) return { error: `A hotel costs $${cost}; you have $${p.cash}.` };

  p.cash -= cost;
  d.houses = 0; d.hotel = true;
  g.bank.houses += 4; g.bank.hotels -= 1;        // the 4 houses go back to the Bank
  logLine(g, `${p.name} upgraded ${s.name} to a hotel for $${cost}.`, 'good');
  const ev = [{ type: 'build', playerId: pid, pos, houses: 0, hotel: true },
              { type: 'cash', playerId: pid, amount: -cost, reason: `Hotel on ${s.name}` }];
  ev.push(...trySettle(g));
  return { events: ev };
}

export function sellHouse(g, pid, pos) {
  const p = player(g, pid), d = g.deeds[pos], s = space(pos);
  if (!d || d.owner !== pid) return { error: 'You do not own that street.' };
  if (d.hotel) return { error: 'Sell the hotel instead.' };
  if (d.houses < 1) return { error: 'There is no house there.' };
  if (g.options.evenBuild) {
    const max = Math.max(...GROUPS[s.group].members.map(m =>
      g.deeds[m].hotel ? 5 : g.deeds[m].houses));
    if (d.houses < max) return { error: 'Sell evenly — take one off the taller streets first.' };
  }
  const refund = houseCost(pos) / 2;
  d.houses -= 1; g.bank.houses += 1; p.cash += refund;
  logLine(g, `${p.name} sold a house on ${s.name} back for $${refund}.`);
  const ev = [{ type: 'build', playerId: pid, pos, houses: d.houses, hotel: false },
              { type: 'cash', playerId: pid, amount: refund, reason: `Sold house on ${s.name}` }];
  ev.push(...trySettle(g));
  return { events: ev };
}

export function sellHotel(g, pid, pos) {
  const p = player(g, pid), d = g.deeds[pos], s = space(pos);
  if (!d || d.owner !== pid) return { error: 'You do not own that street.' };
  if (!d.hotel) return { error: 'There is no hotel there.' };
  // Official: a hotel is exchanged back into 4 houses, so the Bank needs 4 available.
  if (g.options.buildingShortage && g.bank.houses < 4)
    return { error: 'The Bank needs 4 free houses to break up a hotel. Not enough available.' };

  const refund = houseCost(pos) / 2;
  d.hotel = false; d.houses = 4;
  g.bank.hotels += 1; g.bank.houses -= 4;
  p.cash += refund;
  logLine(g, `${p.name} sold the hotel on ${s.name} for $${refund} (back to 4 houses).`);
  const ev = [{ type: 'build', playerId: pid, pos, houses: 4, hotel: false },
              { type: 'cash', playerId: pid, amount: refund, reason: `Sold hotel on ${s.name}` }];
  ev.push(...trySettle(g));
  return { events: ev };
}

// ---------------------------------------------------------------------------
// Mortgages
// ---------------------------------------------------------------------------

export function mortgage(g, pid, pos) {
  const p = player(g, pid), d = g.deeds[pos], s = space(pos);
  if (!d || d.owner !== pid) return { error: 'You do not own that property.' };
  if (d.mortgaged) return { error: 'Already mortgaged.' };
  if (s.group && GROUPS[s.group].members.some(m => g.deeds[m].hotel || g.deeds[m].houses > 0))
    return { error: `Sell every building in the ${GROUPS[s.group].name} set first.` };

  const value = mortgageValue(pos);
  d.mortgaged = true; p.cash += value;
  logLine(g, `${p.name} mortgaged ${s.name} for $${value}.`);
  const ev = [{ type: 'mortgage', playerId: pid, pos, mortgaged: true },
              { type: 'cash', playerId: pid, amount: value, reason: `Mortgaged ${s.name}` }];
  ev.push(...trySettle(g));
  return { events: ev };
}

export function unmortgage(g, pid, pos) {
  const p = player(g, pid), d = g.deeds[pos], s = space(pos);
  if (!d || d.owner !== pid) return { error: 'You do not own that property.' };
  if (!d.mortgaged) return { error: 'That property is not mortgaged.' };
  const cost = Math.round(mortgageValue(pos) * 1.1);     // official: mortgage value + 10%
  if (p.cash < cost) return { error: `Lifting this mortgage costs $${cost}.` };
  p.cash -= cost; d.mortgaged = false;
  logLine(g, `${p.name} lifted the mortgage on ${s.name} for $${cost}.`, 'good');
  return { events: [{ type: 'mortgage', playerId: pid, pos, mortgaged: false },
                    { type: 'cash', playerId: pid, amount: -cost, reason: `Unmortgaged ${s.name}` }] };
}

// ---------------------------------------------------------------------------
// Trading
// ---------------------------------------------------------------------------

function tradeSideValid(g, pid, side) {
  const p = player(g, pid);
  if (!p || p.bankrupt) return 'That player is out of the game.';
  if (side.cash < 0 || side.cash > p.cash) return `${p.name} does not have $${side.cash}.`;
  if (side.jailCards < 0 || side.jailCards > p.jailCards)
    return `${p.name} does not have that many Get Out of Jail Free cards.`;
  for (const pos of side.props) {
    const d = g.deeds[pos];
    if (!d || d.owner !== pid) return `${p.name} does not own ${space(pos).name}.`;
    const s = space(pos);
    // Official: all buildings in a colour set must be sold before a street can be traded.
    if (s.group && GROUPS[s.group].members.some(m => g.deeds[m].hotel || g.deeds[m].houses > 0))
      return `Sell the buildings in the ${GROUPS[s.group].name} set before trading ${s.name}.`;
  }
  return null;
}

/** The 10% the Bank charges for taking on a mortgaged property (official). */
const keepMortgageFee = (pos) => Math.round(mortgageValue(pos) * 0.1);

function feesOn(g, props) {
  return props.reduce((n, pos) => n + (g.deeds[pos].mortgaged ? keepMortgageFee(pos) : 0), 0);
}

/**
 * Can both sides actually afford this deal? Taking on a mortgaged property costs 10% of
 * its mortgage value straight away, so a trade can leave someone short even when the cash
 * they hand over is covered.
 */
function tradeFeasible(g, fromId, toId, give, want) {
  const from = player(g, fromId), to = player(g, toId);
  const fromAfter = from.cash - give.cash + want.cash - feesOn(g, want.props);
  const toAfter = to.cash - want.cash + give.cash - feesOn(g, give.props);
  if (fromAfter < 0)
    return `${from.name} cannot cover this deal — it would leave them $${-fromAfter} short ` +
           'once the mortgage fees are paid.';
  if (toAfter < 0)
    return `${to.name} cannot cover this deal — it would leave them $${-toAfter} short ` +
           'once the mortgage fees are paid.';
  return null;
}

const normSide = (s = {}) => ({
  cash: Math.max(0, Math.floor(Number(s.cash) || 0)),
  props: [...new Set((s.props || []).map(Number).filter(n => g0(n)))],
  jailCards: Math.max(0, Math.floor(Number(s.jailCards) || 0)),
});
const g0 = (n) => Number.isInteger(n) && n >= 0 && n < 40 && isOwnable(n);

export function proposeTrade(g, pid, { toId, give, want }) {
  if (g.phase === 'lobby' || g.phase === 'gameover') return { error: 'Not now.' };
  const from = player(g, pid), to = player(g, toId);
  if (!from || !to || from.id === to.id) return { error: 'Pick another player.' };
  const G = normSide(give), W = normSide(want);
  if (!G.cash && !G.props.length && !G.jailCards && !W.cash && !W.props.length && !W.jailCards)
    return { error: 'An empty trade does nothing.' };
  const e1 = tradeSideValid(g, pid, G); if (e1) return { error: e1 };
  const e2 = tradeSideValid(g, toId, W); if (e2) return { error: e2 };
  const e3 = tradeFeasible(g, pid, toId, G, W); if (e3) return { error: e3 };

  const t = { id: uid('t'), fromId: pid, toId, give: G, want: W, at: Date.now() };
  g.trades.push(t);
  logLine(g, `${from.name} offered ${to.name} a trade.`);
  return { events: [{ type: 'tradeoffer', trade: t }] };
}

export function respondTrade(g, pid, tradeId, accept) {
  const i = g.trades.findIndex(t => t.id === tradeId);
  if (i < 0) return { error: 'That offer is gone.' };
  const t = g.trades[i];
  if (t.toId !== pid && t.fromId !== pid) return { error: 'Not your trade.' };
  if (t.toId !== pid && accept) return { error: 'Only the other player can accept.' };
  g.trades.splice(i, 1);

  const from = player(g, t.fromId), to = player(g, t.toId);
  if (!accept) {
    logLine(g, `${player(g, pid).name} turned the trade down.`);
    return { events: [{ type: 'tradeclosed', tradeId, accepted: false }] };
  }
  // Re-validate: the board may have changed since the offer was made.
  const e1 = tradeSideValid(g, t.fromId, t.give); if (e1) return { error: e1 };
  const e2 = tradeSideValid(g, t.toId, t.want);  if (e2) return { error: e2 };
  const e3 = tradeFeasible(g, t.fromId, t.toId, t.give, t.want); if (e3) return { error: e3 };

  from.cash -= t.give.cash; to.cash += t.give.cash;
  to.cash -= t.want.cash;   from.cash += t.want.cash;
  from.jailCards -= t.give.jailCards; to.jailCards += t.give.jailCards;
  to.jailCards -= t.want.jailCards;   from.jailCards += t.want.jailCards;

  const fees = [];
  const move = (props, newOwnerId) => {
    for (const pos of props) {
      g.deeds[pos].owner = newOwnerId;
      if (g.deeds[pos].mortgaged) {
        // Official: keep the mortgage and pay the Bank 10% of the mortgage value now.
        // tradeFeasible() has already guaranteed this is affordable.
        const fee = keepMortgageFee(pos);
        player(g, newOwnerId).cash -= fee;
        if (g.options.freeParkingPot) g.pot += fee;
        fees.push({ pos, newOwnerId, fee });
      }
    }
  };
  move(t.give.props, t.toId);
  move(t.want.props, t.fromId);

  logLine(g, `${from.name} and ${to.name} agreed a trade.`, 'good');
  for (const f of fees)
    logLine(g, `${player(g, f.newOwnerId).name} paid the Bank $${f.fee} to keep the mortgage on ${space(f.pos).name}.`);

  const ev = [{ type: 'tradedone', trade: t, fees }];
  ev.push(...trySettle(g));
  return { events: ev };
}

export function cancelTrade(g, pid, tradeId) {
  const i = g.trades.findIndex(t => t.id === tradeId && t.fromId === pid);
  if (i < 0) return { error: 'That offer is gone.' };
  g.trades.splice(i, 1);
  return { events: [{ type: 'tradeclosed', tradeId, accepted: false }] };
}

// ---------------------------------------------------------------------------
// Jail actions
// ---------------------------------------------------------------------------

export function payJailFine(g, pid) {
  const p = current(g);
  if (!p || p.id !== pid) return { error: 'Not your turn.' };
  if (!p.inJail) return { error: 'You are not in Jail.' };
  if (g.phase !== 'preroll' || g.rolled) return { error: 'Do this at the start of your turn.' };
  if (p.cash < 50) return { error: 'You need $50. Sell or mortgage something first.' };
  p.cash -= 50;
  if (g.options.freeParkingPot) g.pot += 50;
  p.inJail = false; p.jailTurns = 0;
  logLine(g, `${p.name} paid the $50 fine and is out of Jail.`, 'good');
  return { events: [{ type: 'cash', playerId: pid, amount: -50, reason: 'Jail fine' },
                    { type: 'outofjail', playerId: pid, by: 'fine' }] };
}

export function useJailCard(g, pid) {
  const p = current(g);
  if (!p || p.id !== pid) return { error: 'Not your turn.' };
  if (!p.inJail) return { error: 'You are not in Jail.' };
  if (p.jailCards < 1) return { error: 'You have no Get Out of Jail Free card.' };
  if (g.phase !== 'preroll' || g.rolled) return { error: 'Do this at the start of your turn.' };
  p.jailCards -= 1; p.inJail = false; p.jailTurns = 0;
  returnJailCard(g);                                 // back to the bottom of the pile
  logLine(g, `${p.name} used a Get Out of Jail Free card.`, 'good');
  return { events: [{ type: 'outofjail', playerId: pid, by: 'card' },
                    { type: 'jailcard', playerId: pid, count: p.jailCards }] };
}

// ---------------------------------------------------------------------------
// Rent claiming (official "ask before the next roll" rule)
// ---------------------------------------------------------------------------

export function claimRent(g, pid) {
  if (g.pending?.kind !== 'rentClaim') return { error: 'No rent to claim.' };
  const r = g.pending;
  if (r.to !== pid) return { error: 'That rent is not yours to claim.' };
  g.pending = null;
  const debtor = player(g, r.from);
  logLine(g, `${player(g, pid).name} claimed $${r.amount} rent.`, 'good');
  const res = charge(g, debtor, r.amount, pid, `Rent on ${space(r.pos).name}`);
  const ev = [{ type: 'rent', pos: r.pos, ownerId: pid, debtorId: r.from, amount: r.amount }, ...res.events];
  if (!res.debt) ev.push(...afterLanding(g, false));
  return { events: ev };
}

// ---------------------------------------------------------------------------
// Turn flow
// ---------------------------------------------------------------------------

export function endTurn(g, pid) {
  const p = current(g);
  if (!p || p.id !== pid) return { error: 'Not your turn.' };
  if (g.phase === 'debt') return { error: 'Settle your debt first.' };
  if (g.phase === 'auction') return { error: 'Finish the auction first.' };
  if (g.phase === 'await_buy') return { error: 'Decide on the property first.' };
  if (!g.rolled) return { error: 'You have to roll first.' };
  if (g.pending?.kind === 'rentClaim') {
    logLine(g, `Rent went unclaimed on ${space(g.pending.pos).name} — nothing is owed.`);
    g.pending = null;
  }
  if (g.phase === 'preroll' && g.doubles > 0) return { error: 'You rolled doubles — roll again.' };
  return { events: nextTurn(g, false) };
}

function nextTurn(g, force) {
  const ev = [];
  g.doubles = 0;
  g.rolled = false;
  g.pending = null;

  const left = alive(g);
  if (left.length <= 1) { checkGameOver(g, ev); return ev; }

  // Advance to the next player still in the game. A round ticks over when the seat pointer
  // wraps past the end of the table — not when it happens to land on seat 0, which would
  // stop counting rounds entirely once the first player went bankrupt.
  const from = g.turn;
  let moved = 0;
  do {
    g.turn = (g.turn + 1) % g.players.length;
    moved += 1;
  } while (g.players[g.turn].bankrupt && moved < g.players.length);
  if (from + moved >= g.players.length) g.round += 1;

  if (g.options.roundLimit && g.round > g.options.roundLimit) {
    const ranked = left.map(p => ({ id: p.id, name: p.name, worth: netWorth(g, p.id) }))
                       .sort((a, b) => b.worth - a.worth);
    g.phase = 'gameover';
    g.winner = ranked[0].id;
    logLine(g, `Round limit reached. ${ranked[0].name} wins with a net worth of $${ranked[0].worth}.`, 'good');
    ev.push({ type: 'gameover', winnerId: g.winner, ranked });
    return ev;
  }

  g.phase = 'preroll';
  const np = current(g);
  logLine(g, `${np.name}'s turn.${np.inJail ? ' (In Jail)' : ''}`);
  ev.push({ type: 'turn', playerId: np.id, round: g.round });
  return ev;
}

/** Host escape hatch for a player who has dropped out mid-turn. */
export function forceEndTurn(g, pid) {
  if (pid !== g.hostId) return { error: 'Only the host can skip a turn.' };
  if (g.phase === 'lobby' || g.phase === 'gameover') return { error: 'Not now.' };
  const p = current(g);
  if (g.phase === 'auction') { return { error: 'Finish the auction first.' }; }
  if (g.debt) {
    // A dropped player in debt is declared bankrupt so the game can continue.
    const d = player(g, g.debt.debtorId);
    if (d && !d.connected) {
      const liq = d.cash + liquidatable(g, g.debt.debtorId);
      if (liq < g.debt.amount) return declareBankruptcy(g, g.debt.debtorId);
    }
    return { error: 'That player still owes money.' };
  }
  if (g.phase === 'await_buy') { const r = declineBuy(g, g.pending.playerId); if (r.error) return r; }
  g.rolled = true;
  logLine(g, `Host skipped ${p.name}'s turn.`);
  return { events: nextTurn(g, true) };
}

// ---------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------

/** Public state. Everything here is already visible on a physical table. */
export function view(g) {
  return {
    code: g.code,
    phase: g.phase,
    options: g.options,
    hostId: g.hostId,
    turn: g.turn,
    round: g.round,
    currentId: current(g)?.id ?? null,
    players: g.players.map(p => ({
      id: p.id, name: p.name, token: p.token, cash: p.cash, pos: p.pos,
      inJail: p.inJail, jailTurns: p.jailTurns, jailCards: p.jailCards,
      bankrupt: p.bankrupt, connected: p.connected,
      netWorth: netWorth(g, p.id),
    })),
    deeds: g.deeds,
    bank: g.bank,
    pot: g.pot,
    dice: g.dice,
    doubles: g.doubles,
    rolled: g.rolled,
    pending: g.pending,
    auction: g.auction ? { ...g.auction, bidderId: auctionBidder(g) } : null,
    auctionQueueLength: g.auctionQueue.length,
    debt: g.debt,
    trades: g.trades,
    log: g.log.slice(-60),
    winner: g.winner,
  };
}
