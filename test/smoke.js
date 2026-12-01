// Plays full games with random-but-legal bots and asserts the rules never break.
// Run with:  node test/smoke.js [games] [players]

import * as E from '../server/game/engine.js';
import { BOARD, GROUPS, TOTAL_HOUSES, TOTAL_HOTELS, space, mortgageValue } from '../server/game/board.js';

const GAMES = Number(process.argv[2]) || 60;
const PLAYERS = Number(process.argv[3]) || 0;      // 0 = random 2..10

let failures = 0;
const stats = {
  turns: 0, bankruptcies: 0, auctions: 0, houses: 0, hotels: 0,
  trades: 0, jailings: 0, roundLimitEnds: 0, winners: 0, stuck: 0, stalemate: 0,
};

function fail(game, msg) {
  failures++;
  console.error(`\n  FAIL [${game.code}] ${msg}`);
  console.error(`  phase=${game.phase} turn=${game.turn} round=${game.round}`);
  console.error('  last log:', game.log.slice(-6).map(l => l.text).join(' | '));
}

/** Everything that must always hold true. */
function checkInvariants(g, label) {
  let houses = 0, hotels = 0;
  for (const [posStr, d] of Object.entries(g.deeds)) {
    const pos = Number(posStr);
    const sp = space(pos);

    if (d.hotel) hotels++; else houses += d.houses;

    if (d.houses < 0 || d.houses > 4) return fail(g, `${label}: ${sp.name} has ${d.houses} houses`);
    if (d.hotel && d.houses !== 0) return fail(g, `${label}: ${sp.name} has a hotel and ${d.houses} houses`);
    if ((d.houses > 0 || d.hotel) && sp.type !== 'street')
      return fail(g, `${label}: buildings on a ${sp.type} (${sp.name})`);
    if ((d.houses > 0 || d.hotel) && d.mortgaged)
      return fail(g, `${label}: ${sp.name} is mortgaged and built on`);

    if (d.owner) {
      const o = E.player(g, d.owner);
      if (!o) return fail(g, `${label}: ${sp.name} owned by a ghost`);
      if (o.bankrupt) return fail(g, `${label}: ${sp.name} still owned by bankrupt ${o.name}`);
    }
    if (!d.owner && (d.houses || d.hotel || d.mortgaged))
      return fail(g, `${label}: unowned ${sp.name} has houses/mortgage`);

    // Even-build rule.
    if (sp.group && g.options.evenBuild) {
      const lv = (p) => (g.deeds[p].hotel ? 5 : g.deeds[p].houses);
      const sameOwner = GROUPS[sp.group].members.every(p => g.deeds[p].owner === d.owner && d.owner);
      if (sameOwner) {
        const levels = GROUPS[sp.group].members.map(lv);
        if (Math.max(...levels) - Math.min(...levels) > 1)
          return fail(g, `${label}: ${GROUPS[sp.group].name} set built unevenly (${levels})`);
      }
    }
    // Buildings require the full set.
    if (sp.group && (d.houses > 0 || d.hotel)) {
      const full = GROUPS[sp.group].members.every(p => g.deeds[p].owner === d.owner);
      if (!full) return fail(g, `${label}: built on ${sp.name} without the full set`);
    }
  }

  if (houses + g.bank.houses !== TOTAL_HOUSES)
    return fail(g, `${label}: house count is ${houses} on board + ${g.bank.houses} in bank`);
  if (hotels + g.bank.hotels !== TOTAL_HOTELS)
    return fail(g, `${label}: hotel count is ${hotels} on board + ${g.bank.hotels} in bank`);

  for (const p of g.players) {
    if (p.cash < 0) return fail(g, `${label}: ${p.name} has negative cash (${p.cash})`);
    if (p.jailCards < 0) return fail(g, `${label}: ${p.name} has negative jail cards`);
    if (p.pos < 0 || p.pos > 39) return fail(g, `${label}: ${p.name} is off the board at ${p.pos}`);
    if (p.bankrupt) {
      if (p.cash !== 0) return fail(g, `${label}: bankrupt ${p.name} still holds ${p.cash}`);
      const owns = Object.values(g.deeds).filter(d => d.owner === p.id).length;
      if (owns) return fail(g, `${label}: bankrupt ${p.name} still owns ${owns} deeds`);
    }
  }
  const jailCards = g.players.reduce((n, p) => n + p.jailCards, 0);
  if (jailCards > 2) return fail(g, `${label}: ${jailCards} Get Out of Jail Free cards in play (max 2)`);
}

/** Try every money-raising move available, cheapest damage first. */
function raiseMoney(g, pid) {
  const owned = Object.keys(g.deeds).map(Number).filter(p => g.deeds[p].owner === pid);
  // 1. sell buildings
  for (const pos of owned) {
    if (g.deeds[pos].hotel) { if (!E.sellHotel(g, pid, pos).error) return true; }
  }
  for (const pos of owned) {
    if (g.deeds[pos].houses > 0) { if (!E.sellHouse(g, pid, pos).error) return true; }
  }
  // 2. mortgage, biggest first
  const byValue = owned.filter(p => !g.deeds[p].mortgaged)
    .sort((a, b) => mortgageValue(b) - mortgageValue(a));
  for (const pos of byValue) if (!E.mortgage(g, pid, pos).error) return true;
  return false;
}

function playGame(gi) {
  const n = PLAYERS || 2 + Math.floor(Math.random() * 9);
  const g = E.createGame(`T${String(gi).padStart(3, '0')}`, {
    // exercise the optional rules too
    freeParkingPot: Math.random() < 0.3,
    mustClaimRent: Math.random() < 0.3,
    doubleGoSalary: Math.random() < 0.2,
    incomeTaxPercent: Math.random() < 0.3,
    roundLimit: Math.random() < 0.25 ? 40 : 0,
  });
  for (let i = 0; i < n; i++) E.addPlayer(g, { name: `Bot${i + 1}` });
  const r0 = E.startGame(g, g.hostId);
  if (r0.error) return fail(g, `could not start: ${r0.error}`);

  let steps = 0;
  const MAX = 40000;
  const acts = { roll: 0, endTurn: 0, auction: 0, debt: 0, buy: 0, rentClaim: 0, trade: 0, build: 0 };

  while (g.phase !== 'gameover' && steps < MAX) {
    steps++;
    checkInvariants(g, `step ${steps}`);
    if (failures) return;

    // ---- auction --------------------------------------------------------
    if (g.phase === 'auction' && g.auction) {
      acts.auction++;
      const bidder = E.auctionBidder(g);
      if (!bidder) return fail(g, 'auction with no bidder');
      const p = E.player(g, bidder);
      const sp = space(g.auction.pos);
      const floor = g.auction.highBidder ? g.auction.highBid + 1 : g.auction.minBid;
      const ceiling = Math.min(p.cash, Math.round(sp.price * (0.4 + Math.random() * 0.9)));
      if (floor <= ceiling && Math.random() < 0.72) {
        const r = E.bid(g, bidder, floor + Math.floor(Math.random() * Math.max(1, ceiling - floor)));
        if (r.error) { const r2 = E.passBid(g, bidder); if (r2.error) return fail(g, `auction wedged: ${r2.error}`); }
      } else {
        const r = E.passBid(g, bidder);
        if (r.error) return fail(g, `pass rejected: ${r.error}`);
      }
      continue;
    }

    // ---- debt -----------------------------------------------------------
    if (g.debt) {
      acts.debt++;
      const pid = g.debt.debtorId;
      if (!raiseMoney(g, pid)) {
        const r = E.declareBankruptcy(g, pid);
        if (r.error) return fail(g, `cannot settle and cannot go bankrupt: ${r.error}`);
        stats.bankruptcies++;
      }
      continue;
    }

    // ---- unclaimed rent -------------------------------------------------
    if (g.pending?.kind === 'rentClaim') {
      acts.rentClaim++;
      if (Math.random() < 0.85) {
        const r = E.claimRent(g, g.pending.to);
        if (r.error) return fail(g, `claimRent rejected: ${r.error}`);
      } else {
        g.pending = null;            // the owner forgot to ask — official forfeit
      }
      continue;
    }

    // ---- buy or auction -------------------------------------------------
    if (g.phase === 'await_buy' && g.pending?.kind === 'buy') {
      acts.buy++;
      const pid = g.pending.playerId;
      const p = E.player(g, pid);
      const sp = space(g.pending.pos);
      const wantIt = p.cash >= sp.price * 1.5 && Math.random() < 0.8;
      const r = wantIt ? E.buy(g, pid) : E.declineBuy(g, pid);
      if (r.error) {
        const r2 = E.declineBuy(g, pid);
        if (r2.error) return fail(g, `buy/decline both rejected: ${r.error} / ${r2.error}`);
      }
      if (!wantIt) stats.auctions++;
      continue;
    }

    const cur = E.current(g);
    if (!cur) return fail(g, 'no current player');

    // ---- trading toward a complete set ---------------------------------
    // Without this, every colour group stays split, nobody can build, rents stay
    // trivial and the game runs forever — which is exactly what happens at a real
    // table full of people who refuse to deal. Bots here buy out the odd street.
    if (Math.random() < 0.06) {
      acts.trade++;
      const grp = Object.values(GROUPS)[Math.floor(Math.random() * 8)];
      const held = grp.members.map(q => g.deeds[q].owner);
      if (held.every(Boolean) && new Set(held).size > 1) {
        // whoever already holds the most members tries to buy out the rest
        const tally = new Map();
        for (const o of held) tally.set(o, (tally.get(o) || 0) + 1);
        const buyer = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const buyerP = E.player(g, buyer);
        for (const q of grp.members) {
          const sellerId = g.deeds[q].owner;
          if (sellerId === buyer) continue;
          const offer = Math.min(buyerP.cash, Math.round(space(q).price * 1.6));
          const r = E.proposeTrade(g, buyer, {
            toId: sellerId,
            give: { props: [], cash: offer, jailCards: 0 },
            want: { props: [q], cash: 0, jailCards: 0 },
          });
          if (r.error) continue;
          const t = g.trades[g.trades.length - 1];
          const r2 = E.respondTrade(g, sellerId, t.id, true);
          if (!r2.error) stats.trades++;
          else E.cancelTrade(g, buyer, t.id);
        }
      }
      continue;
    }

    // ---- lift mortgages when flush --------------------------------------
    // A bot that only ever mortgages ends up with a board where no rent is due at all,
    // and the game never resolves. Paying them back off restores the pressure.
    if (!g.debt) {
      for (const p of g.players) {
        if (p.bankrupt || p.cash < 700) continue;
        const stuck = Object.keys(g.deeds).map(Number)
          .filter(q => g.deeds[q].owner === p.id && g.deeds[q].mortgaged);
        if (stuck.length) E.unmortgage(g, p.id, stuck[0]);
      }
    }

    // ---- building -------------------------------------------------------
    // Bots develop properly, otherwise rents stay trivial and the game never ends —
    // which is true of real Monopoly too.
    for (const p of g.players) {
      if (p.bankrupt || g.debt) continue;
      for (const [key, grp] of Object.entries(GROUPS)) {
        if (!grp.members.every(q => g.deeds[q].owner === p.id)) continue;
        if (grp.members.some(q => g.deeds[q].mortgaged)) continue;
        // keep a cash buffer so bots don't instantly bankrupt themselves
        if (p.cash < grp.houseCost * 2 + 150) continue;
        const level = (q) => (g.deeds[q].hotel ? 5 : g.deeds[q].houses);
        const lowest = grp.members.slice().sort((a, b) => level(a) - level(b))[0];
        if (level(lowest) === 4) {
          if (!E.buildHotel(g, p.id, lowest).error) stats.hotels++;
        } else if (level(lowest) < 4) {
          if (!E.buildHouse(g, p.id, lowest).error) stats.houses++;
        }
        void key;
      }
    }

    // ---- the actual turn ------------------------------------------------
    if (g.phase === 'preroll') {
      if (cur.inJail && !g.rolled) {
        const pick = Math.random();
        if (cur.jailCards > 0 && pick < 0.4) { if (E.useJailCard(g, cur.id).error) { /* fall through */ } }
        else if (cur.cash >= 50 && pick < 0.6) { E.payJailFine(g, cur.id); }
      }
      acts.roll++;
      const r = E.roll(g, cur.id);
      if (r.error) return fail(g, `roll rejected: ${r.error}`);
      if (cur.inJail) stats.jailings++;
      stats.turns++;
      continue;
    }

    if (g.phase === 'turnend') {
      acts.endTurn++;
      const r = E.endTurn(g, cur.id);
      if (r.error) return fail(g, `endTurn rejected: ${r.error}`);
      continue;
    }

    return fail(g, `nothing to do in phase "${g.phase}"`);
  }

  if (steps >= MAX) {
    // Monopoly has no termination guarantee: two cash-rich players can trade rent back and
    // forth indefinitely. That is the game, not a bug — so it only counts as a failure if
    // turns stopped happening, which means the engine actually wedged.
    const healthy = acts.roll > 500 && acts.endTurn > 500
      && g.players.filter(p => !p.bankrupt).length >= 2;
    if (healthy) { stats.stalemate++; return; }

    stats.stuck++;
    fail(g, `wedged after ${MAX} steps without finishing`);
    console.error('  step breakdown:', JSON.stringify(acts));
    console.error('  players:', g.players.map(p =>
      `${p.name}${p.bankrupt ? '(out)' : ''}=$${p.cash}`).join(' '));
    const built = Object.entries(g.deeds)
      .filter(([, d]) => d.hotel || d.houses > 0)
      .map(([q, d]) => `${space(Number(q)).short || space(Number(q)).name}:${d.hotel ? 'H' : d.houses}`);
    const mort = Object.values(g.deeds).filter(d => d.mortgaged).length;
    console.error(`  built: ${built.join(' ') || 'nothing'}`);
    console.error(`  mortgaged: ${mort} · bank houses ${g.bank.houses} hotels ${g.bank.hotels}`);
    return;
  }
  checkInvariants(g, 'final');
  if (g.winner) stats.winners++;
  if (g.options.roundLimit && g.round > g.options.roundLimit) stats.roundLimitEnds++;
  const left = g.players.filter(p => !p.bankrupt);
  if (!g.options.roundLimit && left.length !== 1)
    return fail(g, `game over with ${left.length} players left`);
}

// ---------------------------------------------------------------------------

console.log(`Running ${GAMES} games${PLAYERS ? ` with ${PLAYERS} players` : ' (2-10 players)'}…`);
const t0 = Date.now();
for (let i = 0; i < GAMES; i++) {
  playGame(i);
  if (failures) break;
  if ((i + 1) % 10 === 0) process.stdout.write(`  ${i + 1}/${GAMES}\r`);
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);

console.log(`\n${failures ? 'FAILED' : 'PASSED'} — ${GAMES} games in ${secs}s`);
console.log(`  turns taken       ${stats.turns}`);
console.log(`  bankruptcies      ${stats.bankruptcies}`);
console.log(`  auctions held     ${stats.auctions}`);
console.log(`  houses built      ${stats.houses}`);
console.log(`  hotels built      ${stats.hotels}`);
console.log(`  trades agreed     ${stats.trades}`);
console.log(`  games with winner ${stats.winners}`);
console.log(`  ended on rounds   ${stats.roundLimitEnds}`);
if (stats.stalemate) console.log(`  endless stalemates ${stats.stalemate}  (legal — use roundLimit)`);
if (stats.stuck) console.log(`  games WEDGED      ${stats.stuck}`);

// Also verify the static board data against the known official figures.
function checkBoard() {
  const errs = [];
  if (BOARD.length !== 40) errs.push(`board has ${BOARD.length} spaces`);
  const streets = BOARD.filter(s => s.type === 'street');
  if (streets.length !== 22) errs.push(`${streets.length} streets`);
  if (BOARD.filter(s => s.type === 'railroad').length !== 4) errs.push('railroad count');
  if (BOARD.filter(s => s.type === 'utility').length !== 2) errs.push('utility count');
  if (BOARD.filter(s => s.type === 'chance').length !== 3) errs.push('chance count');
  if (BOARD.filter(s => s.type === 'chest').length !== 3) errs.push('chest count');
  if (BOARD.filter(s => s.price != null).length !== 28) errs.push('title deed count');
  for (const s of streets) {
    if (s.rent.length !== 6) errs.push(`${s.name} rent row`);
    for (let i = 1; i < 6; i++)
      if (s.rent[i] <= s.rent[i - 1]) errs.push(`${s.name} rent not increasing at ${i}`);
    if (mortgageValue(s.pos) !== s.price / 2) errs.push(`${s.name} mortgage value`);
  }
  for (const [key, g] of Object.entries(GROUPS)) {
    const members = BOARD.filter(s => s.group === key).map(s => s.pos);
    if (JSON.stringify(members) !== JSON.stringify(g.members))
      errs.push(`${key} membership ${members} vs ${g.members}`);
  }
  // spot-checks against the official title deeds
  const spot = [
    [1, 60, 2, 250, 50], [39, 400, 50, 2000, 200], [37, 350, 35, 1500, 200],
    [24, 240, 20, 1100, 150], [6, 100, 6, 550, 50], [29, 280, 24, 1200, 150],
  ];
  for (const [pos, price, rent0, hotel, house] of spot) {
    const s = space(pos);
    if (s.price !== price) errs.push(`${s.name} price ${s.price} != ${price}`);
    if (s.rent[0] !== rent0) errs.push(`${s.name} base rent ${s.rent[0]} != ${rent0}`);
    if (s.rent[5] !== hotel) errs.push(`${s.name} hotel rent ${s.rent[5]} != ${hotel}`);
    if (GROUPS[s.group].houseCost !== house) errs.push(`${s.name} house cost`);
  }
  if (errs.length) { console.log('\nBOARD DATA ERRORS:'); for (const e of errs) console.log('  ' + e); }
  else console.log('\nBoard data matches the official figures.');
  return errs.length;
}

const boardErrs = checkBoard();
process.exit(failures || boardErrs ? 1 : 0);
