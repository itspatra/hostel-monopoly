// Bootstrap: screens, socket, and the animation queue that keeps the 3D board in step
// with the server's event stream.

import * as scene from './scene3d.js';
import * as ui from './ui.js';
import * as sfx from './audio.js';
import * as net from './net.js';
import { tokenCanvas } from './token-icons.js';

const $ = (s) => document.querySelector(s);

let B = null;                // board + token metadata
let state = null;            // latest authoritative state
let meId = null;
let roomCode = null;
let sceneReady = false;
let pickedToken = null;
let seenTrades = new Set();
// Your seat, so a refresh or a dropped Wi-Fi connection puts you back in the same game.
// sessionStorage is per-tab, which keeps two players sharing one laptop from stealing each
// other's seat; localStorage is the fallback for a tab that was closed and reopened.
const SAVE = 'hostel-monopoly-seat';

function saveSeat(code, playerId) {
  const v = JSON.stringify({ code, playerId });
  try { sessionStorage.setItem(SAVE, v); } catch { /* private mode */ }
  try { localStorage.setItem(SAVE, v); } catch { /* private mode */ }
}

function loadSeat() {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const v = JSON.parse(store.getItem(SAVE) || 'null');
      if (v?.code && v?.playerId) return v;
    } catch { /* ignore */ }
  }
  return null;
}

// Muting is remembered: someone playing in a quiet room should not have to mute every time.
const MUTE_KEY = 'hostel-monopoly-sound';

function loadSound() {
  try { return localStorage.getItem(MUTE_KEY) !== 'off'; } catch { return true; }
}

function applySound(on) {
  sfx.setEnabled(on);
  const b = $('#btn-sound');
  if (!b) return;
  b.classList.toggle('off', !on);
  b.textContent = on ? '♪' : '✕';
  b.title = on ? 'Mute the game' : 'Unmute the game';
  b.setAttribute('aria-label', b.title);
}

function forgetSeat() {
  try { sessionStorage.removeItem(SAVE); } catch { /* ignore */ }
  try { localStorage.removeItem(SAVE); } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
  try {
    B = await (await fetch('/api/board')).json();
  } catch {
    fatal('Could not reach the game server. Is it still running?');
    return;
  }

  // Websocket where there is one, polling where there is not (Vercel). Either way the
  // rest of the client talks to net.js and never knows the difference.
  const conn = await net.connect();
  if (conn.problem) { fatal(conn.problem); return; }
  net.onState(onServerMessage);

  ui.init({ boardData: B, emitter: emit, stateGetter: () => state });

  // token picker on the entry screen (before we have a room)
  pickedToken = B.tokens[0].id;
  redrawEntryGrid();

  wireEntry();
  wireGameChrome();

  // deep link: /?code=ABCDE
  const q = new URLSearchParams(location.search);
  const code = (q.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code) $('#in-code').value = code;

  // Opening the bare address (an IP, say) should be enough — show what's waiting.
  refreshOpenRooms();
  setInterval(() => { if (!roomCode) refreshOpenRooms(); }, 4000);

  // first gesture unlocks audio on iOS/Android
  const unlock = () => { sfx.unlock(); window.removeEventListener('pointerdown', unlock); };
  window.addEventListener('pointerdown', unlock);

  // Coming back from another app: redraw from the authoritative state right away.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state || !sceneReady) return;
    scene.ensurePieces(state.players, B.tokens);
    scene.layoutPieces(state.players);
    scene.syncBoard(state, B.tokens);
    scene.setActivePiece(state.phase === 'gameover' ? null : state.currentId);
    ui.renderGame(state);
  });

  tryRejoin();
}

function fatal(message) {
  document.body.innerHTML =
    '<div style="padding:40px;max-width:620px;margin:0 auto;font:16px/1.6 system-ui;color:#eaf3ec">' +
    '<h1 style="font-size:22px;margin:0 0 12px">Hostel Monopoly cannot start</h1>' +
    `<p style="color:#9bb3a3">${message.replace(/[<>&]/g, '')}</p></div>`;
}

function redrawEntryGrid() {
  ui.renderTokenGrid($('#token-grid'), null, (x) => { pickedToken = x; redrawEntryGrid(); }, pickedToken);
}

// ---------------------------------------------------------------------------
// Entry screen
// ---------------------------------------------------------------------------

function entryError(msg) {
  $('#entry-error').textContent = msg || '';
  if (msg) sfx.play('error');
}

function wireEntry() {
  const nameInput = $('#in-name');
  try { nameInput.value = localStorage.getItem('hostel-monopoly-name') || ''; } catch { /* private mode */ }

  const codeInput = $('#in-code');
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  });

  $('#btn-create').onclick = () => {
    const name = nameInput.value.trim();
    if (!name) return entryError('Put a name in first.');
    rememberName(name);
    entryError('');
    net.createRoom({ name, tokenId: pickedToken }).then(onSeated);
  };

  $('#btn-join').onclick = () => {
    const name = nameInput.value.trim();
    const code = codeInput.value.trim();
    if (!name) return entryError('Put a name in first.');
    if (code.length !== 5) return entryError('A room code is five characters.');
    rememberName(name);
    entryError('');
    net.joinRoom({ code, name, tokenId: pickedToken }).then(onSeated);
  };

  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-join').click(); });
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-create').click(); });

  $('#btn-start').onclick = () => emit('start');
  $('#btn-lobby-rules').onclick = () => {
    sfx.play('click');
    if (state) ui.showRules(state);
  };
}

/**
 * Show the how-to-play cards once per player per game, just before their first turn.
 * Keyed per room in sessionStorage so a refresh mid-game does not pop it up again.
 */
function maybeShowRules() {
  if (!state || state.phase === 'lobby') return;
  const key = `hostel-monopoly-rules-${state.code}`;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); }
  catch { /* private mode: show it, once per load */ }
  ui.showRules(state, { firstTime: true });
}

function rememberName(n) { try { localStorage.setItem('hostel-monopoly-name', n); } catch { /* ignore */ } }

/**
 * List the games on this server that are still in their lobby, so someone handed nothing but
 * an address can tap straight in without being told a code.
 */
async function refreshOpenRooms() {
  const host = $('#open-rooms');
  const list = $('#open-rooms-list');
  if (!host || !list) return;
  let rooms = [];
  try {
    rooms = (await (await fetch('/api/rooms')).json()).rooms || [];
  } catch { host.classList.add('hidden'); return; }

  if (!rooms.length) { host.classList.add('hidden'); list.innerHTML = ''; return; }

  // Don't rebuild while someone is mid-tap on a row that hasn't changed.
  const sig = rooms.map(r => `${r.code}:${r.players}`).join('|');
  if (list.dataset.sig === sig) { host.classList.remove('hidden'); return; }
  list.dataset.sig = sig;

  list.innerHTML = '';
  for (const r of rooms) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'room-row';

    const code = document.createElement('span');
    code.className = 'rr-code';
    code.textContent = r.code;
    row.appendChild(code);

    const who = document.createElement('span');
    who.className = 'rr-who';
    const head = document.createElement('b');
    head.textContent = `${r.host}'s game`;
    who.appendChild(head);
    who.appendChild(document.createTextNode(
      `${r.players} waiting · ${r.names.join(', ')}`));
    row.appendChild(who);

    const go = document.createElement('span');
    go.className = 'rr-go';
    go.textContent = 'Join →';
    row.appendChild(go);

    row.onclick = () => {
      sfx.play('click');
      const name = $('#in-name').value.trim();
      if (!name) { entryError('Put your name in first.'); $('#in-name').focus(); return; }
      rememberName(name);
      entryError('');
      net.joinRoom({ code: r.code, name, tokenId: pickedToken }).then(onSeated);
    };
    list.appendChild(row);
  }
  host.classList.remove('hidden');
}

function onSeated(res) {
  if (!res || res.error) return entryError(res?.error || 'That did not work.');
  meId = res.playerId;
  roomCode = res.code;
  ui.setMe(meId);
  net.setSeat(roomCode, meId);
  saveSeat(roomCode, meId);
  history.replaceState(null, '', `/?code=${roomCode}`);
  sfx.play('join');
  queueState(res.state, []);
}

async function tryRejoin() {
  const saved = loadSeat();
  if (!saved) return;
  const res = await net.rejoinRoom(saved);
  if (!res || res.error) { forgetSeat(); return; }
  meId = res.playerId;
  roomCode = res.code;
  ui.setMe(meId);
  net.setSeat(roomCode, meId);
  saveSeat(roomCode, meId);
  queueState(res.state, []);
  ui.toast('Welcome back.', 'good');
}

// ---------------------------------------------------------------------------
// Server messages
// ---------------------------------------------------------------------------

function emit(event, payload = {}) {
  sfx.unlock();
  net.send(event, payload).then((res) => {
    if (res && res.error) { ui.toast(res.error, 'bad', 3200); sfx.play('error'); }
  });
}

let warnedOffline = false;

function onServerMessage(msg) {
  if (!msg) return;
  if (msg.connectionLost) {
    if (!warnedOffline) {
      warnedOffline = true;
      ui.toast('Lost the connection — trying to get back in…', 'bad', 4000);
    }
    return;
  }
  warnedOffline = false;
  if (!msg.state) return;
  // After a long gap the server cannot replay what we missed, so snap to the truth
  // instead of animating a backlog of other people's turns.
  queueState(msg.state, msg.resync ? [] : (msg.events || []));
}

// ---------------------------------------------------------------------------
// State + animation queue
// ---------------------------------------------------------------------------

let queue = [];
let draining = false;

function queueState(s, events) {
  queue.push({ s, events: events || [] });
  if (!draining) drain();
}

async function drain() {
  draining = true;
  while (queue.length) {
    const { s, events } = queue.shift();
    try { await applyState(s, events); }
    catch (err) { console.error('animation failed', err); }
  }
  draining = false;
}

/**
 * Are we waiting on something that could land at any moment? If so the connection keeps
 * its fast cadence instead of easing off — it is the difference between the lobby feeling
 * instant and feeling broken.
 */
function waitingOnSomething(s) {
  if (!s) return true;
  if (s.phase === 'lobby') return true;
  if (s.phase === 'gameover') return false;
  if (s.auction) return true;
  if (s.debt) return true;
  if (s.currentId === meId) return true;
  if (s.pending?.kind === 'buy' && s.pending.playerId === meId) return true;
  if (s.pending?.kind === 'rentClaim' && s.pending.to === meId) return true;
  if (s.trades?.some(t => t.toId === meId)) return true;
  return false;
}

async function applyState(s, events) {
  const prev = state;
  state = s;
  net.setUrgent(waitingOnSomething(s));

  // --- screens ---------------------------------------------------------
  if (s.phase === 'lobby') {
    show('lobby');
    ui.renderLobby(s);
    return;
  }

  if (!sceneReady) {
    show('game');
    await startScene();
  }

  const moving = events.some(e => ['move', 'tojail'].includes(e.type));
  const rolling = events.some(e => e.type === 'dice');
  scene.ensurePieces(s.players, B.tokens);
  if (!moving) scene.layoutPieces(s.players);
  scene.syncBoard(s, B.tokens);
  // Don't print the roll in the HUD before the dice have actually landed.
  ui.renderGame(s, { suppressDice: rolling });

  await playEvents(events, prev);

  // settle everything to the authoritative truth
  scene.layoutPieces(s.players);
  scene.syncBoard(s, B.tokens);
  scene.setActivePiece(s.phase === 'gameover' ? null : s.currentId);
  ui.renderGame(s);
  syncModals(s, prev);
}

async function playEvents(events, prev) {
  for (const e of events) {
    switch (e.type) {
      case 'rolloff':
        ui.toast(`${e.rolls.find(r => r.id === e.firstId)?.name} rolled highest and starts.`, 'gold', 3400);
        break;

      case 'dice':
        await scene.animateDice(e.dice, e.seed);
        $('#dice-a').textContent = e.dice[0];
        $('#dice-b').textContent = e.dice[1];
        $('#hud-dice').classList.add('show');
        break;

      case 'move': {
        // A card jump has a note and a one-square path; walk the rest.
        if (e.note || e.path.length <= 1) await scene.animateWarp(e.playerId, e.to);
        else await scene.animateMove(e.playerId, e.path, state.players);
        break;
      }

      case 'tojail':
        sfx.play('jail');
        await scene.animateWarp(e.playerId, 10);
        if (e.playerId === meId) ui.toast('Straight to Jail.', 'bad');
        break;

      case 'outofjail':
        sfx.play('free');
        if (e.playerId === meId)
          ui.toast(e.by === 'card' ? 'Out with the card.' : e.by === 'fine' ? 'Fine paid — you are out.' : 'Doubles! Out of Jail.', 'good');
        break;

      case 'card': {
        // Everyone should see the card, but not at the cost of wiping out a panel someone
        // else already had open (a half-built trade, say).
        const drawer = state.players.find(x => x.id === e.playerId);
        if (e.playerId === meId || !ui.currentModal()) {
          ui.showCard(e);
          await sleep(900);
        } else {
          ui.toast(`${drawer?.name} drew: ${e.text}`, e.deck === 'chance' ? 'gold' : '', 4500);
        }
        break;
      }

      case 'cash': {
        if (e.playerId !== meId) break;
        const up = e.amount > 0;
        sfx.play(Math.abs(e.amount) >= 200 ? (up ? 'bigCash' : 'cashDown') : (up ? 'cashUp' : 'cashDown'));
        ui.toast(`${up ? '+' : '−'}${ui.fmt(Math.abs(e.amount))} · ${e.reason}`, up ? 'good' : 'bad', 2400);
        break;
      }

      case 'rent': {
        const owner = state.players.find(p => p.id === e.ownerId);
        const debtor = state.players.find(p => p.id === e.debtorId);
        if (e.ownerId === meId) ui.toast(`${debtor?.name} owes you ${ui.fmt(e.amount)} rent.`, 'good', 3000);
        else if (e.debtorId !== meId) ui.toast(`${debtor?.name} paid ${owner?.name} ${ui.fmt(e.amount)}.`, '', 2400);
        scene.pulseTile(e.pos);
        break;
      }

      case 'rentclaim':
        if (e.ownerId === meId) { sfx.play('youTurn'); ui.toast(`Claim ${ui.fmt(e.amount)} before the next roll!`, 'gold', 4200); }
        break;

      case 'offer':
        if (e.playerId === meId) { sfx.play('deed'); ui.showDeed(e.pos); }
        break;

      case 'bought':
      case 'auctionwon': {
        sfx.play('deed');
        const p = state.players.find(x => x.id === e.playerId);
        const verb = e.type === 'bought' ? 'bought' : 'won';
        ui.toast(`${p?.id === meId ? 'You' : p?.name} ${verb} ${B.board[e.pos].name} for ${ui.fmt(e.price ?? e.amount)}.`,
          p?.id === meId ? 'good' : '', 2800);
        scene.pulseTile(e.pos);
        break;
      }

      case 'auctionnone':
        ui.toast(`Nobody bid on ${B.board[e.pos].name}.`, '', 2400);
        break;

      case 'auctionopen':
        sfx.play('gavel');
        break;

      case 'bid':
        sfx.play('bid');
        break;

      case 'build': {
        sfx.play(e.hotel ? 'hotel' : 'house');
        // Worth noticing when someone else develops — it changes what you can afford to land on.
        if (e.playerId !== meId) {
          const p = state.players.find(x => x.id === e.playerId);
          const what = e.hotel ? 'a hotel' : e.houses ? `${e.houses} house${e.houses > 1 ? 's' : ''}` : null;
          if (what) ui.toast(`${p?.name} now has ${what} on ${B.board[e.pos].name}.`, '', 2600);
        }
        break;
      }

      case 'mortgage':
        sfx.play(e.mortgaged ? 'sell' : 'cashUp');
        break;

      case 'jailcard':
        if (e.playerId === meId) ui.toast('Get Out of Jail Free — keep it.', 'gold');
        break;

      case 'repairs':
        break;

      case 'speeding':
        ui.toast('Three doubles in a row. Speeding!', 'bad', 3000);
        break;

      case 'debt': {
        const p = state.players.find(x => x.id === e.playerId);
        if (e.playerId === meId) { sfx.play('error'); ui.toast(`You owe ${ui.fmt(e.amount)} and cannot cover it.`, 'bad', 4200); }
        else ui.toast(`${p?.name} owes ${ui.fmt(e.amount)} and is short.`, '', 3000);
        break;
      }

      case 'bankrupt': {
        sfx.play('bankrupt');
        const p = state.players.find(x => x.id === e.playerId);
        ui.toast(`${p?.name} is bankrupt and out.`, 'bad', 4000);
        await sleep(500);
        break;
      }

      case 'tradedone': {
        sfx.play('deed');
        const a = state.players.find(x => x.id === e.trade.fromId);
        const b = state.players.find(x => x.id === e.trade.toId);
        ui.toast(`${a?.name} and ${b?.name} made a deal.`, 'gold', 3000);
        break;
      }

      case 'chat':
        ui.addChat(e);
        if (!$('#sheet').classList.contains('open')
            && e.from !== state.players.find(p => p.id === meId)?.name)
          ui.toast(`${e.from}: ${e.text}`, '', 3400);
        break;

      case 'joined': {
        if (e.playerId !== meId) {
          sfx.play('join');
          ui.toast(`${e.name} joined.`, 'good', 2200);
        }
        break;
      }

      case 'turn':
        if (e.playerId === meId) { sfx.play('youTurn'); ui.toast('Your turn.', 'gold', 2200); }
        else sfx.play('turn');
        scene.hideDice();
        $('#hud-dice').classList.remove('show');
        break;

      case 'gameover':
        sfx.play('win');
        await sleep(700);
        ui.showGameOver(state);
        break;
    }
  }
  void prev;
}

// Pauses are for pacing only — a hidden tab should catch up as fast as it can.
const sleep = (ms) => (document.hidden ? Promise.resolve() : new Promise(r => setTimeout(r, ms)));

// ---------------------------------------------------------------------------
// Modals driven by state rather than by events
// ---------------------------------------------------------------------------

function syncModals(s, prev) {
  const open = ui.currentModal();

  // auction: open it for the bidder, refresh it while it runs, close it when done
  if (s.auction) {
    if (open === 'auction' || s.auction.bidderId === meId) ui.showAuction(s);
  } else if (open === 'auction') {
    ui.closeModal();
  }

  // an incoming trade offer
  const mine = s.trades.filter(t => t.toId === meId);
  for (const t of mine) {
    if (!seenTrades.has(t.id)) {
      seenTrades.add(t.id);
      if (!open) ui.showTradeOffer(s, t);
    }
  }
  const live = new Set(s.trades.map(t => t.id));
  for (const id of [...seenTrades]) if (!live.has(id)) seenTrades.delete(id);
  if (open === 'tradeoffer' && !mine.length) ui.closeModal();

  // the buy prompt disappears once it is resolved
  if (open === 'deed' && prev?.phase === 'await_buy' && s.phase !== 'await_buy') ui.closeModal();

  // keep the manage panel fresh while raising money
  if (open === 'manage') ui.showManage(s, !!(s.debt && s.debt.debtorId === meId));
}

// ---------------------------------------------------------------------------
// Screens / chrome
// ---------------------------------------------------------------------------

function show(which) {
  for (const id of ['entry', 'lobby', 'game'])
    $(`#${id}`).classList.toggle('hidden', id !== which);
}

async function startScene() {
  const loader = document.createElement('div');
  loader.className = 'loader';
  loader.innerHTML = '<div class="ld-mark">MONOPOLY</div><div class="ld-bar"><i></i></div>' +
                     '<div class="muted small">Printing the board…</div>';
  $('#game').appendChild(loader);
  await sleep(40);                                   // let the loader paint

  scene.initScene($('#stage'), B);
  scene.onTap((pos) => ui.showDeed(pos));
  sceneReady = true;

  await sleep(260);
  loader.classList.add('gone');
  setTimeout(() => loader.remove(), 500);

  const seat = state.players.findIndex(p => p.id === meId);
  scene.setCameraMode('table', Math.max(0, seat), state.players.length);
  maybeShowRules();
}

function wireGameChrome() {
  $('#btn-cam').onclick = () => {
    sfx.play('click');
    const seat = state ? state.players.findIndex(p => p.id === meId) : 0;
    const mode = scene.cycleCamera(Math.max(0, seat), state?.players.length || 4);
    ui.toast(mode === 'top' ? 'Top-down view' : mode === 'mine' ? 'Your side of the table' : 'Table view', '', 1500);
  };

  applySound(loadSound());
  $('#btn-sound').onclick = () => {
    const on = !loadSound();
    try { localStorage.setItem(MUTE_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
    applySound(on);
    if (on) sfx.play('click');
  };

  $('#btn-rules').onclick = () => { sfx.play('click'); if (state) ui.showRules(state); };

  // Tapping a player's piece on the board is handled by scene.onTap -> deed.
  // Keyboard shortcuts for PC play.
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey) return;
    if (!state || state.phase === 'lobby') return;
    const myTurn = state.currentId === meId;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!myTurn) return;
      if (state.phase === 'preroll' && (!state.rolled || state.doubles > 0)) emit('roll');
      else if (state.phase === 'turnend') emit('endTurn');
    }
    if (e.key === 'm' || e.key === 'M') ui.showManage(state, false);
    if (e.key === 't' || e.key === 'T') ui.showTrade(state);
    if (e.key === 'Escape') ui.closeModal();
    if (e.key === 'l' || e.key === 'L') ui.openSheet('log');
  });
}

// expose a couple of things for quick console poking during development
window.__monopoly = { get state() { return state; }, scene, ui, sfx, net };
void tokenCanvas;

boot();
