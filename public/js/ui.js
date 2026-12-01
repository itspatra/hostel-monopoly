// All the 2D interface: lobby, HUD, action bar, modals, toasts.
// The 3D board shows what is happening; this shows what you can do about it.

import { tokenCanvas, drawTokenIcon } from './token-icons.js';
import * as sfx from './audio.js';

let B = null;            // board data from /api/board
let emit = () => {};     // socket emitter injected by main.js
let getState = () => null;
let meId = null;

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const fmt = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const space = (pos) => B.board[pos];
const groupOf = (pos) => (space(pos).group ? B.groups[space(pos).group] : null);

export function init({ boardData, emitter, stateGetter }) {
  B = boardData;
  emit = emitter;
  getState = stateGetter;
  wireStatic();
}

export function setMe(id) { meId = id; }
export const me = () => {
  const s = getState();
  return s?.players.find(p => p.id === meId) || null;
};

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export function toast(text, tone = '', ms = 2600) {
  const stack = $('#toast-stack');
  if (!stack) return;
  const t = el('div', `toast ${tone}`, text);
  stack.appendChild(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, ms);
  while (stack.children.length > 4) stack.firstChild.remove();
}

// ---------------------------------------------------------------------------
// Modal plumbing
// ---------------------------------------------------------------------------

let modalKind = null;

export function openModal(kind, build, { dismissable = true } = {}) {
  modalKind = kind;
  const host = $('#modal-host'), m = $('#modal');
  m.innerHTML = '';
  build(m);
  host.classList.remove('hidden');
  $('#modal-backdrop').onclick = dismissable ? closeModal : null;
}

export function closeModal() {
  modalKind = null;
  $('#modal-host').classList.add('hidden');
  $('#modal').innerHTML = '';
}

export const currentModal = () => modalKind;

function modalShell(m, { title, sub, body, foot }) {
  const head = el('div', 'modal-head');
  head.appendChild(el('h3', null, title));
  if (sub) head.appendChild(el('p', null, sub));
  m.appendChild(head);
  const b = el('div', 'modal-body');
  if (body) b.appendChild(body);
  m.appendChild(b);
  if (foot) {
    const f = el('div', 'modal-foot');
    for (const btn of foot) f.appendChild(btn);
    m.appendChild(f);
  }
  return { body: b };
}

function button(label, cls, onClick) {
  const b = el('button', `btn ${cls || ''}`, label);
  b.onclick = () => { sfx.play('click'); onClick(b); };
  return b;
}

// ---------------------------------------------------------------------------
// Static wiring
// ---------------------------------------------------------------------------

function wireStatic() {
  // sheet tabs
  document.querySelectorAll('.sheet-tabs .tab').forEach(t => {
    t.onclick = () => {
      document.querySelectorAll('.sheet-tabs .tab').forEach(x => x.classList.remove('active'));
      document.querySelectorAll('.tabpane').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      $(`#pane-${t.dataset.tab}`).classList.add('active');
      if (t.dataset.tab === 'props') renderMyProps();
    };
  });
  $('#btn-sheet').onclick = () => { sfx.play('click'); $('#sheet').classList.toggle('open'); };
  $('#btn-sheet-close').onclick = () => $('#sheet').classList.remove('open');

  $('#chat-form').onsubmit = (e) => {
    e.preventDefault();
    const i = $('#chat-input');
    const v = i.value.trim();
    if (!v) return;
    emit('chat', { text: v });
    i.value = '';
  };
}

export function openSheet(tab) {
  $('#sheet').classList.add('open');
  const t = document.querySelector(`.sheet-tabs .tab[data-tab="${tab}"]`);
  if (t) t.click();
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

const RULES = [
  { key: 'auctionOnDecline', label: 'Mandatory auctions', official: true,
    desc: 'Pass on a property and the Bank auctions it from $10. Official — and it is what keeps games short.' },
  { key: 'evenBuild', label: 'Even build & sell', official: true,
    desc: 'Houses must be spread evenly across a colour set, and sold off the same way.' },
  { key: 'buildingShortage', label: 'Limited buildings', official: true,
    desc: 'Only 32 houses and 12 hotels exist. Running the Bank dry is a real strategy.' },
  { key: 'mustClaimRent', label: 'Claim rent or lose it', official: false,
    desc: 'Official rule: the owner must ask before the next roll. Off by default — online it mostly annoys.' },
  { key: 'freeParkingPot', label: 'Free Parking jackpot', official: false,
    desc: 'Taxes and fines pile up and go to whoever lands on Free Parking. Hasbro specifically tells you not to.' },
  { key: 'doubleGoSalary', label: 'Double salary on GO', official: false,
    desc: 'Land exactly on GO and collect $400 instead of $200.' },
  { key: 'incomeTaxPercent', label: 'Income Tax as 10%', official: false,
    desc: 'The pre-2008 rule: pay whichever is less, $200 or 10% of everything you own.' },
];

export function renderLobby(state) {
  $('#room-code').textContent = state.code;
  const url = `${location.origin}/?code=${state.code}`;
  $('#room-url').textContent = url;
  $('#btn-copy').onclick = async () => {
    sfx.play('click');
    try { await navigator.clipboard.writeText(url); toast('Link copied', 'good'); }
    catch { toast('Copy it from the address bar', 'bad'); }
  };

  const amHost = state.hostId === meId;
  $('#lobby-count').textContent = `(${state.players.length} of 10)`;

  const list = $('#lobby-players');
  list.innerHTML = '';
  for (const p of state.players) {
    const li = el('li');
    const meta = B.tokens.find(t => t.id === p.token) || B.tokens[0];
    li.appendChild(tokenCanvas(p.token, meta.color, 26));
    li.appendChild(el('span', null, p.name));
    if (p.id === state.hostId) li.appendChild(el('span', 'host-tag', 'HOST'));
    else if (p.id === meId) li.appendChild(el('span', 'you-tag', 'you'));
    list.appendChild(li);
  }

  renderTokenGrid($('#lobby-token-grid'), state, (id) => emit('setToken', { tokenId: id }));

  // rules
  const rl = $('#rules-list');
  rl.innerHTML = '';
  for (const r of RULES) {
    const row = el('div', 'rule-row');
    const txt = el('div', 'rule-txt');
    const b = el('b');
    b.textContent = r.label;
    if (r.official) {
      const tag = el('span', 'official', '  OFFICIAL');
      b.appendChild(tag);
    }
    txt.appendChild(b);
    txt.appendChild(el('small', null, r.desc));
    row.appendChild(txt);

    const sw = el('label', 'switch');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!state.options[r.key];
    input.disabled = !amHost;
    input.onchange = () => emit('setOptions', { options: { [r.key]: input.checked } });
    sw.appendChild(input);
    sw.appendChild(el('i'));
    row.appendChild(sw);
    rl.appendChild(row);
  }

  // numeric options
  for (const [key, label, step, desc] of [
    ['startingCash', 'Starting cash', 50, 'Official is $1,500 each.'],
    ['roundLimit', 'Round limit', 1, '0 means play until one player is left. Handy with 7+ players.'],
  ]) {
    const row = el('div', 'rule-row');
    const txt = el('div', 'rule-txt');
    txt.appendChild(el('b', null, label));
    txt.appendChild(el('small', null, desc));
    row.appendChild(txt);
    const wrap = el('div', 'rule-num');
    const input = document.createElement('input');
    input.type = 'number'; input.step = String(step);
    input.value = state.options[key];
    input.disabled = !amHost;
    input.onchange = () => emit('setOptions', { options: { [key]: Number(input.value) } });
    wrap.appendChild(input);
    row.appendChild(wrap);
    rl.appendChild(row);
  }

  const start = $('#btn-start');
  start.disabled = !amHost || state.players.length < 2;
  $('#lobby-hint').textContent = !amHost
    ? 'Waiting for the host to start.'
    : state.players.length < 2
      ? 'At least two players are needed.'
      : `${state.players.length} players ready. Highest dice roll goes first.`;
}

export function renderTokenGrid(host, state, onPick, selected) {
  host.innerHTML = '';
  const taken = new Map((state?.players || []).map(p => [p.token, p.id]));
  const mine = selected ?? (state?.players || []).find(p => p.id === meId)?.token;
  for (const t of B.tokens) {
    const b = el('button', 'token-opt');
    b.type = 'button';
    const takenBy = taken.get(t.id);
    b.disabled = !!takenBy && takenBy !== meId;
    if (t.id === mine) b.classList.add('sel');
    const cv = tokenCanvas(t.id, t.color, 30);
    b.appendChild(cv);
    b.appendChild(el('span', null, t.name));
    b.onclick = () => { sfx.play('click'); onPick(t.id); };
    host.appendChild(b);
  }
}

// ---------------------------------------------------------------------------
// Game HUD
// ---------------------------------------------------------------------------

export function renderGame(state, opts = {}) {
  $('#tb-code').textContent = state.code;
  $('#tb-round').textContent = `ROUND ${state.round}`;

  const cur = state.players.find(p => p.id === state.currentId);
  const chip = $('#turn-chip');
  const isMine = cur?.id === meId;
  chip.classList.toggle('mine', isMine);
  $('#turn-name').textContent = state.phase === 'gameover'
    ? 'Game over'
    : isMine ? 'Your turn' : `${cur?.name || '—'}'s turn`;
  const meta = cur ? B.tokens.find(t => t.id === cur.token) : null;
  $('#turn-dot').style.background = meta?.color || '#888';
  $('#turn-dot').style.color = meta?.color || '#888';

  // dice readout
  if (!opts.suppressDice) {
    const [a, b] = state.dice;
    $('#dice-a').textContent = a || '–';
    $('#dice-b').textContent = b || '–';
    $('#hud-dice').classList.toggle('show', !!(a && b));
  }

  $('#hud-bank').innerHTML =
    `Houses left <b>${state.bank.houses}</b><br>Hotels left <b>${state.bank.hotels}</b>` +
    (state.options.freeParkingPot ? `<br>Pot <b>${fmt(state.pot)}</b>` : '');

  renderPlayers(state);
  renderActions(state);
  renderLog(state);
  if ($('#pane-props').classList.contains('active')) renderMyProps();
}

function renderPlayers(state) {
  const host = $('#players-strip');
  host.innerHTML = '';
  for (const p of state.players) {
    const meta = B.tokens.find(t => t.id === p.token) || B.tokens[0];
    const card = el('div', 'pcard');
    if (p.id === state.currentId && state.phase !== 'gameover') card.classList.add('turn');
    if (p.bankrupt) card.classList.add('out');
    card.style.borderLeftColor = meta.color;

    card.appendChild(tokenCanvas(p.token, meta.color, 30));

    const col = el('div');
    const name = el('div', 'pc-name');
    name.appendChild(document.createTextNode(p.name));
    if (p.id === meId) name.appendChild(el('small', null, '(you)'));
    if (p.inJail) name.appendChild(el('span', 'flag jail', 'JAIL'));
    else if (!p.connected) name.appendChild(el('span', 'flag off', 'OFF'));
    col.appendChild(name);
    col.appendChild(el('div', 'pc-cash', p.bankrupt ? 'Bankrupt' : fmt(p.cash)));

    const props = Object.entries(state.deeds).filter(([, d]) => d.owner === p.id).length;
    const bits = [`${props} deed${props === 1 ? '' : 's'}`, `worth ${fmt(p.netWorth)}`];
    if (p.jailCards) bits.push(`${p.jailCards}× jail card`);
    col.appendChild(el('div', 'pc-meta', bits.join(' · ')));
    card.appendChild(col);

    card.onclick = () => { sfx.play('click'); showPlayerSheet(p.id); };
    host.appendChild(card);
  }
}

function renderLog(state) {
  const list = $('#log-list');
  const atBottom = list.parentElement.scrollTop + list.parentElement.clientHeight
                   >= list.parentElement.scrollHeight - 40;
  list.innerHTML = '';
  for (const l of state.log) list.appendChild(el('li', l.tone || '', l.text));
  if (atBottom) list.parentElement.scrollTop = list.parentElement.scrollHeight;
}

export function addChat({ from, text }) {
  const list = $('#chat-list');
  const li = el('li');
  li.appendChild(el('b', null, `${from}: `));
  li.appendChild(document.createTextNode(text));
  list.appendChild(li);
  list.scrollTop = list.scrollHeight;
  while (list.children.length > 120) list.firstChild.remove();
}

// ---------------------------------------------------------------------------
// Action bar
// ---------------------------------------------------------------------------

function renderActions(state) {
  const bar = $('#actionbar');
  bar.innerHTML = '';
  const m = me();
  if (!m) return;

  const hint = (text, urgent) => {
    const h = el('div', `hint ${urgent ? 'urgent' : ''}`, text);
    bar.appendChild(h);
  };
  const add = (label, cls, ev, payload) => {
    bar.appendChild(button(label, cls, () => emit(ev, payload || {})));
  };

  if (state.phase === 'gameover') {
    bar.appendChild(button('See the standings', 'btn-gold', () => showGameOver(state)));
    return;
  }
  if (m.bankrupt) { hint('You are out of this one. Watching the rest.'); return; }

  const myTurn = state.currentId === meId;
  const cur = state.players.find(p => p.id === state.currentId);

  // --- auction -----------------------------------------------------------
  if (state.phase === 'auction' && state.auction) {
    const mine = state.auction.bidderId === meId;
    hint(mine ? 'Your bid.' : `Auction: ${space(state.auction.pos).name}`, mine);
    bar.appendChild(button('Open the auction', 'btn-gold', () => showAuction(state)));
    return;
  }

  // --- debt --------------------------------------------------------------
  if (state.debt) {
    const d = state.debt;
    const debtor = state.players.find(p => p.id === d.debtorId);
    if (d.debtorId === meId) {
      hint(`You owe ${fmt(d.amount)} — ${d.reason}. Raise it or go bankrupt.`, true);
      bar.appendChild(button('Raise money', 'btn-gold', () => showManage(state, true)));
      bar.appendChild(button('Trade', '', () => showTrade(state)));
      bar.appendChild(button('Declare bankruptcy', 'btn-danger', () => confirmBankruptcy(state)));
    } else {
      hint(`Waiting for ${debtor?.name} to settle ${fmt(d.amount)}.`);
      bar.appendChild(button('Trade', '', () => showTrade(state)));
      if (state.hostId === meId && debtor && !debtor.connected) add('Skip them', 'btn-danger', 'forceEndTurn');
    }
    return;
  }

  // --- rent waiting to be claimed ---------------------------------------
  if (state.pending?.kind === 'rentClaim') {
    const r = state.pending;
    if (r.to === meId) {
      hint(`${fmt(r.amount)} rent is owed to you — claim it before the next roll.`, true);
      add(`Collect ${fmt(r.amount)}`, 'btn-primary', 'claimRent');
      return;
    }
    hint(`${state.players.find(p => p.id === r.to)?.name} has rent to claim.`);
  }

  // --- a property is on offer -------------------------------------------
  if (state.phase === 'await_buy' && state.pending?.kind === 'buy') {
    const pos = state.pending.pos;
    if (state.pending.playerId === meId) {
      const price = space(pos).price;
      const broke = m.cash < price;
      hint(broke ? `${space(pos).name} costs ${fmt(price)} — you only have ${fmt(m.cash)}.`
                 : `${space(pos).name} is unowned.`, true);
      const buyBtn = button(`Buy for ${fmt(price)}`, 'btn-primary',
        () => { emit('buy'); closeModal(); });
      buyBtn.disabled = broke;
      bar.appendChild(buyBtn);
      bar.appendChild(button(state.options.auctionOnDecline ? 'Pass → auction' : 'Pass', '',
        () => { emit('declineBuy'); closeModal(); }));
      bar.appendChild(button('Look at the deed', '', () => showDeed(pos)));
      if (broke) bar.appendChild(button('Raise money', 'btn-gold', () => showManage(state, false)));
      return;
    }
    hint(`${cur?.name} is deciding on ${space(pos).name}.`);
    bar.appendChild(button('Look at the deed', '', () => showDeed(pos)));
    return;
  }

  // --- normal turn -------------------------------------------------------
  if (myTurn) {
    if (m.inJail && !state.rolled) {
      hint(`You are in Jail — attempt ${Math.min(m.jailTurns + 1, 3)} of 3.`);
      add('Roll for doubles', 'btn-primary', 'roll');
      if (m.jailCards > 0) add('Use jail card', 'btn-gold', 'useJailCard');
      bar.appendChild(button('Pay $50 fine', '', () => emit('payJailFine')));
    } else if (!state.rolled || (state.phase === 'preroll' && state.doubles > 0)) {
      hint(state.doubles > 0
        ? `Doubles! Roll again (${state.doubles} in a row — three sends you to Jail).`
        : 'Your move.');
      add(state.doubles > 0 ? 'Roll again' : 'Roll the dice', 'btn-primary', 'roll');
    } else {
      hint('Build, trade, or end your turn.');
      add('End turn', 'btn-primary', 'endTurn');
    }
  } else {
    hint(`${cur?.name || 'Someone'} is playing${cur && !cur.connected ? ' (disconnected)' : ''}.`);
    if (state.hostId === meId && cur && !cur.connected) add('Skip their turn', 'btn-danger', 'forceEndTurn');
  }

  // Always available: houses may be bought at any time, and so may deals.
  bar.appendChild(button('Manage', '', () => showManage(state, false)));
  bar.appendChild(button('Trade', '', () => showTrade(state)));
}

// ---------------------------------------------------------------------------
// Title deed card
// ---------------------------------------------------------------------------

function deedCard(pos, state) {
  const sp = space(pos);
  const g = groupOf(pos);
  const d = state.deeds[pos] || {};
  const card = el('div', 'deed');

  const band = el('div', 'deed-band');
  if (g) {
    band.style.background = g.color;
    // Yellow and light blue need dark text to stay readable.
    if (['yellow', 'lightblue'].includes(sp.group)) band.classList.add('light');
  } else {
    band.style.background = '#2c2a24';
  }
  band.appendChild(el('small', null, 'TITLE DEED'));
  band.appendChild(el('b', null, sp.name.toUpperCase()));
  card.appendChild(band);

  const rows = el('div', 'deed-rows');
  const row = (k, v, hi) => {
    const r = el('div', `r ${hi ? 'hi' : ''}`);
    r.appendChild(el('span', null, k));
    r.appendChild(el('span', null, v));
    rows.appendChild(r);
  };

  if (sp.type === 'street') {
    row('Rent', fmt(sp.rent[0]), true);
    row('With colour set', fmt(sp.rent[0] * 2));
    rows.appendChild(el('hr'));
    for (let i = 1; i <= 4; i++) row(`With ${i} house${i > 1 ? 's' : ''}`, fmt(sp.rent[i]));
    row('With HOTEL', fmt(sp.rent[5]), true);
    rows.appendChild(el('hr'));
    row('Houses cost', `${fmt(g.houseCost)} each`);
    row('Hotel costs', `${fmt(g.houseCost)} + 4 houses`);
    row('Mortgage value', fmt(sp.price / 2));
    rows.appendChild(el('div', 'note',
      'Rent doubles on an unimproved set once you own every street in the colour group.'));
  } else if (sp.type === 'railroad') {
    row('1 railroad', fmt(B.railroadRent[1]), true);
    row('2 railroads', fmt(B.railroadRent[2]));
    row('3 railroads', fmt(B.railroadRent[3]));
    row('4 railroads', fmt(B.railroadRent[4]));
    rows.appendChild(el('hr'));
    row('Mortgage value', fmt(sp.price / 2));
  } else if (sp.type === 'utility') {
    row('One utility owned', `${B.utilityMultiplier[1]}× the dice`, true);
    row('Both utilities owned', `${B.utilityMultiplier[2]}× the dice`);
    rows.appendChild(el('hr'));
    row('Mortgage value', fmt(sp.price / 2));
    rows.appendChild(el('div', 'note',
      'A Chance card sending you here always charges 10× the dice, whoever owns it.'));
  } else {
    rows.appendChild(el('div', 'note', sp.name));
  }
  card.appendChild(rows);

  const owner = el('div', 'deed-owner');
  const op = state.players.find(p => p.id === d.owner);
  owner.appendChild(el('span', null, op ? `Owned by ${op.name}` : 'Unowned'));
  const right = [];
  if (sp.price != null) right.push(`Price ${fmt(sp.price)}`);
  if (d.mortgaged) right.push('MORTGAGED');
  if (d.hotel) right.push('HOTEL');
  else if (d.houses) right.push(`${d.houses} house${d.houses > 1 ? 's' : ''}`);
  owner.appendChild(el('span', null, right.join(' · ')));
  card.appendChild(owner);

  return card;
}

export function showDeed(pos) {
  const state = getState();
  if (!state) return;
  const sp = space(pos);
  sfx.play('deed');
  openModal('deed', (m) => {
    const foot = [];
    if (state.phase === 'await_buy' && state.pending?.kind === 'buy'
        && state.pending.pos === pos && state.pending.playerId === meId) {
      const buyBtn = button(`Buy for ${fmt(sp.price)}`, 'btn-primary', () => { emit('buy'); closeModal(); });
      buyBtn.disabled = (me()?.cash ?? 0) < sp.price;
      foot.push(buyBtn);
      foot.push(button(state.options.auctionOnDecline ? 'Pass → auction' : 'Pass', '',
        () => { emit('declineBuy'); closeModal(); }));
    } else {
      foot.push(button('Close', '', closeModal));
    }
    modalShell(m, { title: sp.name, sub: describeSpace(pos), body: deedCard(pos, state), foot });
  });
}

function describeSpace(pos) {
  const sp = space(pos);
  switch (sp.type) {
    case 'go': return 'Collect $200 every time you pass or land here.';
    case 'jail': return 'Just visiting, unless you were sent here.';
    case 'parking': return 'Officially, nothing happens. Relax.';
    case 'gotojail': return 'Straight to Jail. No $200.';
    case 'tax': return `Pay the Bank ${fmt(sp.amount)}.`;
    case 'chance': return 'Draw the top Chance card and do what it says.';
    case 'chest': return 'Draw the top Community Chest card and do what it says.';
    case 'street': return `${B.groups[sp.group].name} set · square ${pos}`;
    default: return `Square ${pos}`;
  }
}

// ---------------------------------------------------------------------------
// How to play — shown once to each player before their first turn
// ---------------------------------------------------------------------------

/**
 * The pages are built from the live options, so a player reads the rules that actually
 * apply to this game rather than a generic summary that might contradict the board.
 */
function rulePages(state) {
  const o = state.options;
  const money = (n) => fmt(n);

  const pages = [
    {
      title: 'The idea',
      lines: [
        ['Go round the board', `Roll two dice, move that many squares, and do whatever the square says. Pass GO and the Bank pays you ${money(o.goSalary)}.`],
        ['Buy things', 'Land on an unowned street, railroad or utility and you can buy it. Then everyone else pays you rent for landing there.'],
        ['Last one standing wins', o.roundLimit
          ? `This game stops after ${o.roundLimit} rounds and the richest player wins.`
          : 'Everyone else goes bankrupt and you are the only one left. There is no points system.'],
        ['You start with', `${money(o.startingCash)} each. The Bank never runs out of money.`],
      ],
    },
    {
      title: 'Buying and rent',
      lines: [
        ['Buy it or lose it', o.auctionOnDecline
          ? 'If you land on something unowned and do not buy it, the Bank auctions it immediately, starting at $10. Anyone can bid — including you. This is the official rule and it keeps games short.'
          : 'If you do not buy it, it simply stays unowned. (Auctions are switched off in this game.)'],
        ['Colour sets are everything', 'Own every street of one colour and the rent on all of them doubles straight away — before you build anything.'],
        ['Railroads', '$25 rent if you own one, then $50, $100, $200 as you collect more.'],
        ['Utilities', 'Rent is 4× the dice you just rolled, or 10× if the owner has both.'],
        ['Rent is automatic', o.mustClaimRent
          ? 'Careful: in this game the owner must claim rent before the next player rolls, or it is forfeit.'
          : 'Rent is taken for you — nobody can forget to ask.'],
      ],
    },
    {
      title: 'Building',
      lines: [
        ['You need the whole colour set', 'Then tap Manage and start buying houses. Rent climbs very fast — this is how you actually win.'],
        ['Any time you like', 'Houses can be bought even when it is not your turn.'],
        ['Build evenly', o.evenBuild
          ? 'You cannot put a second house on a street until every street in that set has one.'
          : 'Even building is switched off, so you can stack houses wherever you like.'],
        ['4 houses, then a hotel', 'The four houses go back to the Bank when you upgrade.'],
        ['The Bank can run dry', o.buildingShortage
          ? 'There are only 32 houses and 12 hotels in the whole game. If they run out, nobody can build until someone sells. Buying up houses to block other people is a real tactic.'
          : 'Building supply is unlimited in this game.'],
      ],
    },
    {
      title: 'Jail, cards and tax',
      lines: [
        ['Three ways into Jail', 'Landing on Go To Jail, drawing the card, or rolling doubles three times in a row.'],
        ['Three ways out', 'Pay $50, use a Get Out of Jail Free card, or roll doubles. You get three attempts; after the third you pay the $50 anyway.'],
        ['Jail is not a holiday — but close', 'You still collect rent, build, mortgage and trade while you are in there.'],
        ['Chance and Community Chest', '16 cards each. Some move you, some pay you, two of them send you to Jail.'],
        ['Tax', `Income Tax ${o.incomeTaxPercent ? 'lets you pay $200 or 10% of everything you own, whichever is less' : 'is $200'}. Luxury Tax is $100.`],
        ['Free Parking', o.freeParkingPot
          ? 'House rule on: taxes and fines pile up here and go to whoever lands on it.'
          : 'Nothing happens. That jackpot everyone plays with is not in the rulebook.'],
      ],
    },
    {
      title: 'When money runs out',
      lines: [
        ['Mortgage', 'Tap Manage to mortgage a property for half its price. You get no rent on it until you pay back the mortgage plus 10%.'],
        ['Sell buildings', 'Back to the Bank for half what you paid. You have to clear every building in a colour set before you can mortgage or trade any of it.'],
        ['Trade', 'Any time, with anyone — property, cash and Get Out of Jail Free cards. This is how colour sets actually get completed, so talk to each other.'],
        ['Bankrupt', 'Only when you genuinely cannot raise the money. Everything you own goes to whoever you owed, or back to the Bank to be auctioned off.'],
      ],
    },
    {
      title: 'Using this thing',
      lines: [
        ['Tap a square', 'See its title deed — rent at every level, house cost, who owns it.'],
        ['Tap a player', 'See everything they own, and offer them a trade.'],
        ['Drag and pinch', 'Spin the board around and zoom in. The ◯ button jumps between table view, your side, and straight down.'],
        ['Everyone sees everything', 'Dice, moves and buildings appear on all screens at the same moment. You do not need to tell anyone what you rolled.'],
        ['The ♪ button', 'Mutes the game. It remembers your choice.'],
      ],
    },
  ];
  return pages;
}

export function showRules(state, { firstTime = false } = {}) {
  let page = 0;
  const pages = rulePages(state);

  const render = () => openModal('rules', (m) => {
    const p = pages[page];
    const body = el('div');

    const dots = el('div', 'rule-dots');
    pages.forEach((_, i) => {
      const dot = el('button', `rule-dot ${i === page ? 'on' : ''}`);
      dot.type = 'button';
      dot.setAttribute('aria-label', `Page ${i + 1}`);
      dot.onclick = () => { page = i; render(); };
      dots.appendChild(dot);
    });
    body.appendChild(dots);

    const list = el('div', 'rule-points');
    for (const [head, text] of p.lines) {
      const row = el('div', 'rule-point');
      row.appendChild(el('b', null, head));
      row.appendChild(el('span', null, text));
      list.appendChild(row);
    }
    body.appendChild(list);

    const foot = [];
    if (page > 0) foot.push(button('Back', '', () => { page--; render(); }));
    if (page < pages.length - 1) {
      foot.push(button('Next', 'btn-primary', () => { page++; render(); }));
      if (firstTime) foot.push(button('Skip', '', closeModal));
    } else {
      foot.push(button(firstTime ? "Let's play" : 'Close', 'btn-primary', closeModal));
    }

    modalShell(m, {
      title: p.title,
      sub: `How to play · ${page + 1} of ${pages.length}`,
      body, foot,
    });
  });

  render();
}

// ---------------------------------------------------------------------------
// Chance / Community Chest card
// ---------------------------------------------------------------------------

export function showCard({ deck, text }) {
  sfx.play('card');
  openModal('card', (m) => {
    const face = el('div', `cardface ${deck === 'chance' ? 'chance' : 'chest'}`);
    face.appendChild(el('div', 'cf-kind', deck === 'chance' ? 'CHANCE' : 'COMMUNITY CHEST'));
    face.appendChild(el('div', 'cf-mark', deck === 'chance' ? '?' : '✉'));
    face.appendChild(el('div', 'cf-text', text));
    modalShell(m, {
      title: deck === 'chance' ? 'Chance' : 'Community Chest',
      body: face,
      foot: [button('Alright', 'btn-primary', closeModal)],
    });
  });
  setTimeout(() => { if (currentModal() === 'card') closeModal(); }, 4200);
}

// ---------------------------------------------------------------------------
// Auction
// ---------------------------------------------------------------------------

export function showAuction(state) {
  const a = state.auction;
  if (!a) return;
  const sp = space(a.pos);
  const g = groupOf(a.pos);
  const m0 = me();
  const isMine = a.bidderId === meId;
  const floor = a.highBidder ? a.highBid + 1 : a.minBid;

  // Keep whatever the player had typed across state refreshes.
  const prev = document.querySelector('#bid-input')?.value;

  openModal('auction', (m) => {
    const body = el('div');

    const head = el('div', 'auction-prop');
    head.appendChild(el('div', 'ap-name', sp.name));
    head.appendChild(el('div', 'muted small', `List price ${fmt(sp.price)} · mortgage ${fmt(sp.price / 2)}`));
    if (g) {
      const bandEl = el('div', 'ap-band');
      bandEl.style.background = g.color;
      head.appendChild(bandEl);
    }
    body.appendChild(head);

    const bs = el('div', 'bid-state');
    bs.appendChild(el('div', 'bs-amt', a.highBidder ? fmt(a.highBid) : '—'));
    bs.appendChild(el('div', 'bs-who', a.highBidder
      ? `leading: ${state.players.find(p => p.id === a.highBidder)?.name}`
      : 'no bids yet · opens at $10'));
    body.appendChild(bs);

    if (isMine && m0 && !m0.bankrupt) {
      const quick = el('div', 'bid-quick');
      const opts = [floor, floor + 10, floor + 25, floor + 50, Math.round(sp.price / 2), sp.price]
        .filter((v, i, arr) => v >= floor && v <= m0.cash && arr.indexOf(v) === i)
        .slice(0, 5);
      for (const v of opts) quick.appendChild(button(fmt(v), '', () => emit('bid', { amount: v })));
      body.appendChild(quick);

      const canBid = m0.cash >= floor;
      const row = el('div', 'bid-row');
      const inp = document.createElement('input');
      inp.id = 'bid-input';
      inp.type = 'number';
      inp.min = String(floor);
      inp.max = String(m0.cash);
      inp.value = prev && Number(prev) >= floor ? prev : String(floor);
      inp.disabled = !canBid;
      row.appendChild(inp);
      const bidBtn = button('Bid', 'btn-gold', () => emit('bid', { amount: Number(inp.value) }));
      bidBtn.disabled = !canBid;
      row.appendChild(bidBtn);
      body.appendChild(row);
      body.appendChild(el('p', 'muted small', canBid
        ? `Minimum ${fmt(floor)} · you have ${fmt(m0.cash)}`
        : `You would need ${fmt(floor)} and have ${fmt(m0.cash)} — you can only pass.`));
    } else {
      body.appendChild(el('p', 'muted small',
        `Waiting on ${state.players.find(p => p.id === a.bidderId)?.name || '—'}.`));
    }

    const bl = el('div', 'bidders');
    for (const id of a.bidders) {
      const p = state.players.find(x => x.id === id);
      if (!p) continue;
      const out = a.passed.includes(id) || p.bankrupt;
      const r = el('div', `br ${id === a.bidderId && !out ? 'now' : ''} ${out ? 'out' : ''}`);
      r.appendChild(el('span', null, p.name + (p.id === meId ? ' (you)' : '')));
      r.appendChild(el('span', null, out ? 'passed' : fmt(p.cash)));
      bl.appendChild(r);
    }
    body.appendChild(bl);

    const foot = [];
    if (isMine) foot.push(button('Pass', 'btn-danger', () => emit('passBid')));
    foot.push(button('Hide', '', closeModal));

    modalShell(m, {
      title: 'Auction',
      sub: 'Bidding starts at $10 and anyone can raise by $1 — including whoever passed on it.',
      body, foot,
    });
  }, { dismissable: true });
}

// ---------------------------------------------------------------------------
// Manage property: build, sell, mortgage
// ---------------------------------------------------------------------------

export function showManage(state, debtMode) {
  const m0 = me();
  if (!m0) return;

  openModal('manage', (m) => {
    const body = el('div');

    if (debtMode && state.debt?.debtorId === meId) {
      const banner = el('div', 'bid-state');
      banner.appendChild(el('div', 'bs-amt', fmt(state.debt.amount)));
      banner.appendChild(el('div', 'bs-who', `owed — ${state.debt.reason}. You have ${fmt(m0.cash)}.`));
      body.appendChild(banner);
    }

    const mine = Object.entries(state.deeds)
      .filter(([, d]) => d.owner === meId)
      .map(([p]) => Number(p));

    if (!mine.length) {
      body.appendChild(el('p', 'muted', 'You do not own anything yet.'));
    }

    // Group streets by colour set, then railroads and utilities.
    const byGroup = new Map();
    const others = [];
    for (const pos of mine) {
      const sp = space(pos);
      if (sp.group) {
        if (!byGroup.has(sp.group)) byGroup.set(sp.group, []);
        byGroup.get(sp.group).push(pos);
      } else others.push(pos);
    }

    for (const [gk, positions] of byGroup) {
      const g = B.groups[gk];
      const full = g.members.every(p => state.deeds[p].owner === meId);
      const block = el('div', 'group-block');
      const head = el('div', 'group-head');
      const sw = el('div', 'group-swatch');
      sw.style.background = g.color;
      head.appendChild(sw);
      head.appendChild(el('span', null, g.name));
      if (full) head.appendChild(el('span', 'full', '· complete set'));
      else head.appendChild(el('span', null, `· ${positions.length} of ${g.members.length}`));
      block.appendChild(head);

      for (const pos of positions.sort((a, b) => a - b))
        block.appendChild(propRow(state, pos, full));
      body.appendChild(block);
    }

    if (others.length) {
      const block = el('div', 'group-block');
      const head = el('div', 'group-head');
      head.appendChild(el('span', null, 'Railroads & Utilities'));
      block.appendChild(head);
      for (const pos of others.sort((a, b) => a - b))
        block.appendChild(propRow(state, pos, false));
      body.appendChild(block);
    }

    body.appendChild(el('p', 'muted small',
      `Bank stock: ${state.bank.houses} houses, ${state.bank.hotels} hotels. ` +
      'Houses can be bought at any time, even when it is not your turn.'));

    const foot = [button('Done', 'btn-primary', closeModal)];
    if (debtMode) foot.unshift(button('Declare bankruptcy', 'btn-danger', () => confirmBankruptcy(state)));

    modalShell(m, {
      title: 'Your property',
      sub: `Cash ${fmt(m0.cash)} · net worth ${fmt(m0.netWorth)}`,
      body, foot,
    });
  });
}

function propRow(state, pos, fullSet) {
  const sp = space(pos);
  const d = state.deeds[pos];
  const g = groupOf(pos);
  const row = el('div', 'prop-row');
  if (d.mortgaged) row.classList.add('mortgaged');

  const left = el('div');
  const nm = el('div', 'pr-name');
  nm.textContent = sp.name;
  if (d.hotel) {
    const pips = el('span', 'build-pips');
    pips.appendChild(el('i', 'hotel'));
    nm.appendChild(pips);
  } else if (d.houses) {
    const pips = el('span', 'build-pips');
    for (let i = 0; i < d.houses; i++) pips.appendChild(el('i'));
    nm.appendChild(pips);
  }
  left.appendChild(nm);

  const sub = [];
  if (d.mortgaged) sub.push(`mortgaged · lift for ${fmt(Math.round(sp.price / 2 * 1.1))}`);
  else if (sp.type === 'street') {
    const rent = d.hotel ? sp.rent[5] : d.houses ? sp.rent[d.houses]
      : fullSet ? sp.rent[0] * 2 : sp.rent[0];
    sub.push(`rent ${fmt(rent)}`);
    if (g) sub.push(`house ${fmt(g.houseCost)}`);
  } else sub.push(`mortgage ${fmt(sp.price / 2)}`);
  left.appendChild(el('div', 'pr-sub', sub.join(' · ')));
  row.appendChild(left);

  const btns = el('div', 'pr-btns');
  const anyBuilt = g && g.members.some(p => state.deeds[p].hotel || state.deeds[p].houses > 0);

  if (sp.type === 'street' && fullSet && !d.mortgaged
      && !g.members.some(p => state.deeds[p].mortgaged)) {
    if (d.hotel) {
      btns.appendChild(button('Sell hotel', '', () => emit('sellHotel', { pos })));
    } else if (d.houses === 4) {
      btns.appendChild(button('Hotel', 'btn-gold', () => emit('buildHotel', { pos })));
      btns.appendChild(button('−', '', () => emit('sellHouse', { pos })));
    } else {
      btns.appendChild(button('+', 'btn-primary', () => emit('buildHouse', { pos })));
      if (d.houses > 0) btns.appendChild(button('−', '', () => emit('sellHouse', { pos })));
    }
  }
  if (!d.mortgaged && !anyBuilt)
    btns.appendChild(button('Mortgage', '', () => emit('mortgage', { pos })));
  if (d.mortgaged)
    btns.appendChild(button('Lift', '', () => emit('unmortgage', { pos })));
  btns.appendChild(button('Deed', '', () => showDeed(pos)));
  row.appendChild(btns);
  return row;
}

function renderMyProps() {
  const state = getState();
  const host = $('#props-list');
  if (!state || !host) return;
  host.innerHTML = '';
  const mine = Object.entries(state.deeds).filter(([, d]) => d.owner === meId).map(([p]) => Number(p));
  if (!mine.length) { host.appendChild(el('p', 'muted', 'Nothing yet. Buy something.')); return; }
  for (const pos of mine.sort((a, b) => a - b)) {
    const sp = space(pos);
    const g = groupOf(pos);
    const full = g && g.members.every(p => state.deeds[p].owner === meId);
    const r = propRow(state, pos, !!full);
    host.appendChild(r);
    void sp;
  }
}

// ---------------------------------------------------------------------------
// Trading
// ---------------------------------------------------------------------------

export function showTrade(state) {
  const m0 = me();
  if (!m0) return;
  const partners = state.players.filter(p => p.id !== meId && !p.bankrupt);
  if (!partners.length) { toast('No one left to trade with.', 'bad'); return; }

  let withId = partners[0].id;

  const render = () => openModal('trade', (m) => {
    const them = state.players.find(p => p.id === withId);
    const body = el('div');

    // partner picker
    const pick = el('div', 'bid-quick');
    for (const p of partners) {
      const b = button(p.name, p.id === withId ? 'btn-gold' : '', () => { withId = p.id; render(); });
      pick.appendChild(b);
    }
    body.appendChild(pick);

    const grid = el('div', 'trade-grid');
    const mkCol = (title, player, idPrefix) => {
      const col = el('div', 'trade-col');
      col.appendChild(el('h4', null, title));
      const list = el('div', 'chk-list');
      const owned = Object.entries(state.deeds)
        .filter(([, d]) => d.owner === player.id).map(([p]) => Number(p)).sort((a, b) => a - b);
      if (!owned.length) list.appendChild(el('p', 'muted small', 'No property.'));
      for (const pos of owned) {
        const sp = space(pos);
        const g = groupOf(pos);
        const blocked = g && g.members.some(p => state.deeds[p].hotel || state.deeds[p].houses > 0);
        const lab = el('label', `chk ${blocked ? 'dis' : ''}`);
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.pos = String(pos);
        cb.className = `${idPrefix}-prop`;
        cb.disabled = !!blocked;
        lab.appendChild(cb);
        if (g) { const sw = el('span', 'sw'); sw.style.background = g.color; lab.appendChild(sw); }
        lab.appendChild(el('span', null,
          sp.name + (state.deeds[pos].mortgaged ? ' (mortgaged)' : '') + (blocked ? ' — has buildings' : '')));
        list.appendChild(lab);
      }
      col.appendChild(list);

      const cashRow = el('div', 'trade-cash');
      cashRow.appendChild(el('span', null, 'Cash'));
      const ci = document.createElement('input');
      ci.type = 'number'; ci.min = '0'; ci.max = String(player.cash); ci.value = '0';
      ci.id = `${idPrefix}-cash`;
      cashRow.appendChild(ci);
      col.appendChild(cashRow);

      if (player.jailCards > 0) {
        const jr = el('div', 'trade-cash');
        jr.appendChild(el('span', null, 'Jail cards'));
        const ji = document.createElement('input');
        ji.type = 'number'; ji.min = '0'; ji.max = String(player.jailCards); ji.value = '0';
        ji.id = `${idPrefix}-jail`;
        jr.appendChild(ji);
        col.appendChild(jr);
      }
      col.appendChild(el('p', 'muted small', `Has ${fmt(player.cash)}`));
      return col;
    };

    grid.appendChild(mkCol('You give', m0, 'give'));
    grid.appendChild(mkCol(`${them.name} gives`, them, 'want'));
    body.appendChild(grid);
    body.appendChild(el('p', 'muted small',
      'A street cannot be traded while any property in its colour set has buildings on it. ' +
      'Taking on a mortgaged property costs 10% of its mortgage value straight away.'));

    const collect = (prefix) => ({
      cash: Number(document.querySelector(`#${prefix}-cash`)?.value || 0),
      jailCards: Number(document.querySelector(`#${prefix}-jail`)?.value || 0),
      props: [...document.querySelectorAll(`.${prefix}-prop`)]
        .filter(c => c.checked).map(c => Number(c.dataset.pos)),
    });

    modalShell(m, {
      title: 'Propose a trade',
      sub: 'Deals can be made at any time, on anyone’s turn.',
      body,
      foot: [
        button('Send the offer', 'btn-primary', () => {
          emit('proposeTrade', { toId: withId, give: collect('give'), want: collect('want') });
          closeModal();
          toast('Offer sent.', 'good');
        }),
        button('Cancel', '', closeModal),
      ],
    });
  });

  render();
}

export function showTradeOffer(state, trade) {
  const from = state.players.find(p => p.id === trade.fromId);
  const sideList = (side, who) => {
    const d = el('div', 'trade-col');
    d.appendChild(el('h4', null, `${who} gives`));
    const items = [];
    if (side.cash) items.push(fmt(side.cash));
    if (side.jailCards) items.push(`${side.jailCards}× Get Out of Jail Free`);
    for (const pos of side.props)
      items.push(space(pos).name + (state.deeds[pos].mortgaged ? ' (mortgaged)' : ''));
    if (!items.length) items.push('nothing');
    const ul = el('div', 'chk-list');
    for (const it of items) ul.appendChild(el('div', 'chk', it));
    d.appendChild(ul);
    return d;
  };

  sfx.play('deed');
  openModal('tradeoffer', (m) => {
    const body = el('div');
    const grid = el('div', 'trade-grid');
    grid.appendChild(sideList(trade.give, from?.name || 'They'));
    grid.appendChild(sideList(trade.want, 'You'));
    body.appendChild(grid);
    modalShell(m, {
      title: `${from?.name || 'Someone'} proposes a trade`,
      body,
      foot: [
        button('Accept', 'btn-primary', () => { emit('respondTrade', { tradeId: trade.id, accept: true }); closeModal(); }),
        button('Decline', 'btn-danger', () => { emit('respondTrade', { tradeId: trade.id, accept: false }); closeModal(); }),
      ],
    });
  }, { dismissable: false });
}

// ---------------------------------------------------------------------------
// Bankruptcy / game over / player sheet
// ---------------------------------------------------------------------------

function confirmBankruptcy(state) {
  const d = state.debt;
  openModal('bankrupt', (m) => {
    const body = el('div');
    body.appendChild(el('p', null,
      `You owe ${fmt(d.amount)}. Declaring bankruptcy puts you out of the game.`));
    body.appendChild(el('p', 'muted small', d.creditorId
      ? 'Everything you own — cash, deeds, mortgaged property and jail cards — goes to the player you owe.'
      : 'Your mortgages are cancelled and all your property goes back to the Bank to be auctioned off.'));
    modalShell(m, {
      title: 'Declare bankruptcy?',
      body,
      foot: [
        button('Yes, I am out', 'btn-danger', () => { emit('bankrupt'); closeModal(); }),
        button('Keep trying', 'btn-primary', closeModal),
      ],
    });
  });
}

export function showGameOver(state) {
  const ranked = state.players
    .map(p => ({ ...p, worth: p.bankrupt ? 0 : p.netWorth }))
    .sort((a, b) => (a.id === state.winner ? -1 : b.id === state.winner ? 1 : b.worth - a.worth));
  const w = state.players.find(p => p.id === state.winner);
  const meta = w ? B.tokens.find(t => t.id === w.token) : null;

  openModal('over', (m) => {
    const body = el('div');
    const win = el('div', 'winner');
    if (w && meta) win.appendChild(tokenCanvas(w.token, meta.color, 86));
    win.appendChild(el('h2', null, w ? `${w.name} wins` : 'Game over'));
    win.appendChild(el('p', null, w?.id === meId
      ? 'The last one standing. Well played.'
      : 'Everyone else went bankrupt.'));
    body.appendChild(win);

    const ol = el('ul', 'standings');
    ranked.forEach((p, i) => {
      const li = el('li', p.id === state.winner ? 'w' : '');
      li.appendChild(el('span', null, `${i + 1}. ${p.name}${p.id === meId ? ' (you)' : ''}`));
      li.appendChild(el('span', null, p.bankrupt ? 'bankrupt' : fmt(p.worth)));
      ol.appendChild(li);
    });
    body.appendChild(ol);

    modalShell(m, {
      title: 'Final standings',
      body,
      foot: [button('New game', 'btn-primary', () => location.reload())],
    });
  });
}

function showPlayerSheet(pid) {
  const state = getState();
  const p = state.players.find(x => x.id === pid);
  if (!p) return;
  const meta = B.tokens.find(t => t.id === p.token) || B.tokens[0];

  openModal('player', (m) => {
    const body = el('div');
    const head = el('div', 'auction-prop');
    head.appendChild(tokenCanvas(p.token, meta.color, 56));
    head.appendChild(el('div', 'ap-name', p.name));
    head.appendChild(el('div', 'muted small',
      `${fmt(p.cash)} cash · net worth ${fmt(p.netWorth)}` +
      (p.jailCards ? ` · ${p.jailCards}× jail card` : '') +
      (p.inJail ? ' · in Jail' : '') + (p.bankrupt ? ' · bankrupt' : '')));
    body.appendChild(head);

    const owned = Object.entries(state.deeds)
      .filter(([, d]) => d.owner === pid).map(([q]) => Number(q)).sort((a, b) => a - b);
    if (!owned.length) body.appendChild(el('p', 'muted', 'Owns nothing.'));

    const byGroup = new Map();
    const others = [];
    for (const pos of owned) {
      const sp = space(pos);
      if (sp.group) {
        if (!byGroup.has(sp.group)) byGroup.set(sp.group, []);
        byGroup.get(sp.group).push(pos);
      } else others.push(pos);
    }
    const blockFor = (label, color, positions, full) => {
      const block = el('div', 'group-block');
      const h = el('div', 'group-head');
      if (color) { const sw = el('div', 'group-swatch'); sw.style.background = color; h.appendChild(sw); }
      h.appendChild(el('span', null, label));
      if (full) h.appendChild(el('span', 'full', '· complete set'));
      block.appendChild(h);
      for (const pos of positions) {
        const d = state.deeds[pos];
        const r = el('div', 'prop-row');
        if (d.mortgaged) r.classList.add('mortgaged');
        const left = el('div');
        const nm = el('div', 'pr-name', space(pos).name);
        if (d.hotel) { const q = el('span', 'build-pips'); q.appendChild(el('i', 'hotel')); nm.appendChild(q); }
        else if (d.houses) {
          const q = el('span', 'build-pips');
          for (let i = 0; i < d.houses; i++) q.appendChild(el('i'));
          nm.appendChild(q);
        }
        left.appendChild(nm);
        left.appendChild(el('div', 'pr-sub', d.mortgaged ? 'mortgaged' : `rent ${fmt(liveRent(state, pos))}`));
        r.appendChild(left);
        const btns = el('div', 'pr-btns');
        btns.appendChild(button('Deed', '', () => showDeed(pos)));
        r.appendChild(btns);
        block.appendChild(r);
      }
      return block;
    };
    for (const [gk, positions] of byGroup) {
      const g = B.groups[gk];
      body.appendChild(blockFor(g.name, g.color, positions,
        g.members.every(q => state.deeds[q].owner === pid)));
    }
    if (others.length) body.appendChild(blockFor('Railroads & Utilities', null, others, false));

    const foot = [button('Close', '', closeModal)];
    if (pid !== meId && !p.bankrupt && state.phase !== 'gameover' && !me()?.bankrupt)
      foot.unshift(button(`Offer ${p.name} a trade`, 'btn-gold', () => { closeModal(); showTrade(state); }));
    modalShell(m, { title: p.name, body, foot });
  });
}

/** Rent that would actually be charged right now. */
function liveRent(state, pos) {
  const sp = space(pos);
  const d = state.deeds[pos];
  if (!d.owner || d.mortgaged) return 0;
  if (sp.type === 'street') {
    if (d.hotel) return sp.rent[5];
    if (d.houses) return sp.rent[d.houses];
    const g = B.groups[sp.group];
    return g.members.every(p => state.deeds[p].owner === d.owner) ? sp.rent[0] * 2 : sp.rent[0];
  }
  if (sp.type === 'railroad') {
    const n = B.board.filter(s => s.type === 'railroad' && state.deeds[s.pos].owner === d.owner).length;
    return B.railroadRent[n] || 0;
  }
  const n = B.board.filter(s => s.type === 'utility' && state.deeds[s.pos].owner === d.owner).length;
  return (B.utilityMultiplier[n] || 0) * 7;
}

export { drawTokenIcon, fmt };
