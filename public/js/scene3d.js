// The 3D table: board, pieces, buildings, dice, camera and animation.
//
// Everything the player sees in 3D lives here. The module exposes a small promise-based
// animation API (`animateMove`, `animateDice`) that main.js awaits in sequence, so the board
// stays in step with the server's event stream.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  BOARD_SIZE, HALF, CORNER, TILE_W, INNER, BAND_FRAC,
  drawBoard, tileGeom, inwardOf, axisOf, posFromWorld,
} from './board-texture.js';
import { buildPiece, buildHouse, buildHotel, buildDie, dieTopQuaternion } from './pieces.js';
import * as sfx from './audio.js';

const THICK = 0.5;                 // board thickness; the body sits on the table at y = 0
const BOARD_TOP = THICK;           // y of the playing surface — everything stands on this
const PIECE_SCALE = 1.5;           // tokens read clearly at a normal camera distance

let renderer, scene, camera, controls, raycaster;
let boardTop, feltPlane;
let boardData = null;
let tapHandler = null;

const pieces = new Map();          // playerId -> { group, pos, color }
const housePool = [];              // reusable house meshes
const hotelPool = [];
const markerPool = [];             // owner strips
let pulseRing = null;
let dice = [];
let diceGroup = null;

let camMode = 'table';
let seatAngle = 0;
const clock = new THREE.Clock();
let running = false;

const isSmall = () => Math.min(window.innerWidth, window.innerHeight) < 620;

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function initScene(canvas, data) {
  boardData = data;

  renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#071509');

  camera = new THREE.PerspectiveCamera(46, 1, 0.1, 200);
  camera.position.set(0, 23, 23);                       // replaced by resize()/setCameraMode

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.4, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 13;
  controls.maxDistance = 46;
  controls.minPolarAngle = 0.08;
  controls.maxPolarAngle = 1.30;          // never let the camera slip under the table
  controls.rotateSpeed = 0.85;
  controls.zoomSpeed = 0.9;

  raycaster = new THREE.Raycaster();

  buildLights();
  buildTable();
  buildBoard();
  buildPulse();
  buildDice();

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 120));
  resize();
  camera.position.copy(presetPosition('table'));
  controls.update();
  installTap(canvas);

  running = true;
  renderer.setAnimationLoop(tick);
  return { renderer, scene, camera };
}

function buildLights() {
  scene.add(new THREE.HemisphereLight('#cfe4ff', '#1b3a26', 0.62));

  const key = new THREE.DirectionalLight('#fff4de', 1.45);
  key.position.set(13, 24, 11);
  key.castShadow = true;
  const S = isSmall() ? 1024 : 2048;
  key.shadow.mapSize.set(S, S);
  key.shadow.camera.left = -15; key.shadow.camera.right = 15;
  key.shadow.camera.top = 15;   key.shadow.camera.bottom = -15;
  key.shadow.camera.near = 6;   key.shadow.camera.far = 60;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  const fill = new THREE.DirectionalLight('#9fc7ff', 0.34);
  fill.position.set(-14, 12, -10);
  scene.add(fill);

  // A warm lamp above the table edge, for a bit of depth on the pieces.
  const lamp = new THREE.PointLight('#ffd9a0', 38, 34, 2);
  lamp.position.set(-5, 9, 8);
  scene.add(lamp);
}

function buildTable() {
  const g = new THREE.PlaneGeometry(90, 90);
  const m = new THREE.MeshStandardMaterial({ color: '#12301d', roughness: 0.95, metalness: 0 });
  feltPlane = new THREE.Mesh(g, m);
  feltPlane.rotation.x = -Math.PI / 2;
  feltPlane.position.y = -0.02;
  feltPlane.receiveShadow = true;
  scene.add(feltPlane);
}

function buildBoard() {
  // --- the board body: a slightly oversized slab so a dark rim shows round the face ---
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_SIZE + 0.34, THICK, BOARD_SIZE + 0.34),
    new THREE.MeshStandardMaterial({ color: '#1b2a18', roughness: 0.8, metalness: 0.04 })
  );
  body.position.y = THICK / 2;          // sits on the table, top face exactly at BOARD_TOP
  body.castShadow = true;
  body.receiveShadow = true;
  scene.add(body);

  // --- the printed face ---
  const size = isSmall() ? 2048 : Math.min(3072, renderer.capabilities.maxTextureSize || 2048);
  const cv = drawBoard(boardData, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;

  boardTop = new THREE.Mesh(
    new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.0 })
  );
  boardTop.rotation.x = -Math.PI / 2;      // the mapping contract in board-texture.js
  boardTop.position.y = BOARD_TOP + 0.002; // just clear of the slab, no z-fighting
  boardTop.receiveShadow = true;
  scene.add(boardTop);
}

function buildPulse() {
  const g = new THREE.RingGeometry(0.42, 0.74, 32);
  const m = new THREE.MeshBasicMaterial({
    color: '#ffe08a', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
  });
  pulseRing = new THREE.Mesh(g, m);
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = BOARD_TOP + 0.012;
  pulseRing.visible = false;
  scene.add(pulseRing);
}

function buildDice() {
  diceGroup = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const d = buildDie(0.62);
    d.visible = false;
    diceGroup.add(d);
    dice.push(d);
  }
  scene.add(diceGroup);
}

/**
 * On a tall screen a low, raking angle squashes the board into a thin band with dead space
 * above it; looking down more steeply makes it closer to square, so it fills the screen.
 */
const rakingPolar = () => (camera.aspect < 0.95 ? 0.52 : 0.86);   // radians from straight down

/**
 * Distance at which the whole board just fits, whatever the aspect ratio.
 * Three.js `fov` is the *vertical* angle, so a portrait phone has a much narrower horizontal
 * field — framing on fov alone either crops the board or leaves it tiny. Fit the board's
 * width against the horizontal field and its foreshortened depth against the vertical one,
 * then take whichever constraint is tighter.
 */
function fitDistance(polar) {
  const margin = 1.07;
  const R = (BOARD_SIZE / 2) * margin;
  const h = BOARD_TOP;
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 1;
  const tanH = tanV * aspect;
  const cos = Math.cos(polar), sin = Math.sin(polar);

  // Solve the four corners exactly. The near pair is much closer to the camera than the
  // board centre, so they are what actually decides the framing — approximating with the
  // centre distance leaves the corners hanging off the edges of the screen.
  let D = 0;
  for (const sz of [-1, 1]) {
    const xCam = R;                                      // |x| is the same for both sides
    const yCam = h * sin - sz * R * cos;
    const need = Math.max(xCam / tanH, Math.abs(yCam) / tanV);
    D = Math.max(D, h * cos + sz * R * sin + need);
  }
  return Number.isFinite(D) ? THREE.MathUtils.clamp(D, 12, 160) : 30;
}

/** Camera position for a preset, as a direction on a sphere around the board. */
function presetPosition(mode) {
  const polar = mode === 'top' ? 0.04 : rakingPolar();
  const D = fitDistance(polar);
  const az = mode === 'mine' ? seatAngle : 0;
  return new THREE.Vector3(
    Math.sin(polar) * Math.sin(az) * D,
    Math.cos(polar) * D,
    Math.sin(polar) * Math.cos(az) * D
  );
}

const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

function resize() {
  // A zero-height viewport happens for real: rotating a phone, an on-screen keyboard
  // opening, a tab being restored. Dividing by it gives a non-finite aspect, which poisons
  // the camera position with NaN and leaves a permanently black screen.
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = 46;
  camera.updateProjectionMatrix();

  const D = fitDistance(rakingPolar());
  controls.minDistance = D * 0.25;
  controls.maxDistance = D * 1.6;

  if (!finite(camera.position) || !finite(controls.target)) {
    controls.target.set(0, 0.4, 0);
    camera.position.copy(presetPosition(camMode));
  } else {
    // If a rotation left the board cropped, pull back until it fits again.
    const d = camera.position.distanceTo(controls.target);
    if (d > 1e-4 && (d > controls.maxDistance || d < controls.minDistance)) {
      camera.position.sub(controls.target)
        .setLength(THREE.MathUtils.clamp(d, controls.minDistance, controls.maxDistance))
        .add(controls.target);
    } else if (d <= 1e-4) {
      camera.position.copy(presetPosition(camMode));
    }
  }
  controls.update();
}

// ---------------------------------------------------------------------------
// World positions
// ---------------------------------------------------------------------------

/** Where a piece stands on a square — toward the outer edge, away from the houses. */
function pieceSpot(pos, index = 0, total = 1) {
  const g = tileGeom(pos);
  const inw = inwardOf(pos);
  const ax = axisOf(pos);
  const corner = g.side.length === 2;
  // Sit in the outer part of the tile.
  const outward = corner ? 0.12 : -0.42;
  let x = g.x + inw.x * outward;
  let z = g.z + inw.z * outward;
  if (total > 1) {
    // Fan the pieces out along the tile so none is hidden.
    const span = Math.min(g.long * 0.62, 1.05);
    const t = total === 1 ? 0 : (index - (total - 1) / 2) / Math.max(1, total - 1);
    x += ax.x * t * span;
    z += ax.z * t * span;
    // Stagger depth a touch when the tile is crowded.
    const row = (index % 2) * 0.17;
    x += inw.x * row; z += inw.z * row;
  }
  return { x, z };
}

/** Where buildings sit: on the colour band, along the inner edge. */
function buildingSpots(pos, count) {
  const g = tileGeom(pos);
  const inw = inwardOf(pos);
  const ax = axisOf(pos);
  const bandDepth = g.deep * BAND_FRAC;
  const off = g.deep / 2 - bandDepth / 2;
  const cx = g.x + inw.x * off;
  const cz = g.z + inw.z * off;
  const spots = [];
  const spacing = Math.min(0.30, (g.long - 0.16) / Math.max(1, count));
  for (let i = 0; i < count; i++) {
    const t = (i - (count - 1) / 2) * spacing;
    spots.push({ x: cx + ax.x * t, z: cz + ax.z * t });
  }
  return spots;
}

/** Yaw that makes a model face the middle of the board. */
function faceInward(pos) {
  const inw = inwardOf(pos);
  return Math.atan2(inw.x, inw.z);
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export function setPlayers(players, tokenMeta) {
  ensurePieces(players, tokenMeta);
  layoutPieces(players);
}

/**
 * Create or remove piece meshes to match the player list, without moving anything.
 * main.js calls this before replaying move animations so pieces do not snap to their
 * final squares before the animation runs.
 */
export function ensurePieces(players, tokenMeta) {
  const seen = new Set();
  for (const p of players) {
    seen.add(p.id);
    let e = pieces.get(p.id);
    const meta = tokenMeta.find(t => t.id === p.token) || tokenMeta[0];
    if (!e || e.token !== p.token) {
      if (e) scene.remove(e.group);
      const group = buildPiece(p.token, meta.color);
      // Real tokens are about as wide as a square; the raw models are built smaller so they
      // stay in proportion when several share a tile.
      group.scale.setScalar(PIECE_SCALE);
      group.position.y = BOARD_TOP;
      scene.add(group);
      e = { group, token: p.token, pos: p.pos, color: meta.color };
      pieces.set(p.id, e);
    }
    e.group.visible = !p.bankrupt;
    e.pos = p.pos;
  }
  for (const [id, e] of pieces) {
    if (!seen.has(id)) { scene.remove(e.group); pieces.delete(id); }
  }
}

/** Where a piece currently stands, which may lag the server during an animation. */
export function pieceAt(playerId) { return pieces.get(playerId)?.pos ?? null; }

/** Put every piece on its square, fanned out when several share one. */
export function layoutPieces(players) {
  const byTile = new Map();
  for (const p of players) {
    if (p.bankrupt) continue;
    if (!byTile.has(p.pos)) byTile.set(p.pos, []);
    byTile.get(p.pos).push(p.id);
  }
  for (const [pos, ids] of byTile) {
    ids.forEach((id, i) => {
      const e = pieces.get(id);
      if (!e) return;
      const s = pieceSpot(pos, i, ids.length);
      e.group.position.set(s.x, BOARD_TOP, s.z);
      e.group.rotation.y = faceInward(pos);
      e.pos = pos;
    });
  }
}

export function pieceColor(playerId) {
  return pieces.get(playerId)?.color || '#999999';
}

// ---------------------------------------------------------------------------
// Buildings + ownership markers
// ---------------------------------------------------------------------------

function takeFromPool(pool, make) {
  const free = pool.find(o => !o.userData.inUse);
  if (free) { free.userData.inUse = true; free.visible = true; return free; }
  const o = make();
  o.userData.inUse = true;
  scene.add(o);
  pool.push(o);
  return o;
}

function releasePool(pool) {
  for (const o of pool) { o.userData.inUse = false; o.visible = false; }
}

/** Redraw houses, hotels and the little owner strips from the authoritative state. */
export function syncBoard(state, tokenMeta) {
  releasePool(housePool);
  releasePool(hotelPool);
  releasePool(markerPool);

  const colorOf = (pid) => {
    const p = state.players.find(x => x.id === pid);
    if (!p) return '#888888';
    return (tokenMeta.find(t => t.id === p.token) || {}).color || '#888888';
  };

  for (const [posStr, d] of Object.entries(state.deeds)) {
    const pos = Number(posStr);
    if (!d.owner) continue;

    // Ownership strip along the outer edge of the square.
    const g = tileGeom(pos);
    const inw = inwardOf(pos);
    const ax = axisOf(pos);
    const m = takeFromPool(markerPool, () => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1, 0.045, 0.17),
        new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.25 })
      );
      mesh.castShadow = false;
      return mesh;
    });
    const len = g.long * 0.78;
    m.scale.set(len, 1, 1);
    const off = g.deep / 2 - 0.13;
    m.position.set(g.x - inw.x * off, BOARD_TOP + 0.022, g.z - inw.z * off);
    m.rotation.y = Math.atan2(ax.x, ax.z) + Math.PI / 2;
    const c = new THREE.Color(colorOf(d.owner));
    if (d.mortgaged) c.lerp(new THREE.Color('#2a2a2a'), 0.62);
    m.material.color.copy(c);
    m.material.emissive = c.clone().multiplyScalar(d.mortgaged ? 0.02 : 0.14);

    // Houses / hotel.
    if (d.hotel) {
      const spot = buildingSpots(pos, 1)[0];
      const o = takeFromPool(hotelPool, buildHotel);
      o.position.set(spot.x, BOARD_TOP, spot.z);
      o.rotation.y = Math.atan2(ax.x, ax.z) + Math.PI / 2;
    } else if (d.houses > 0) {
      const spots = buildingSpots(pos, d.houses);
      for (const spot of spots) {
        const o = takeFromPool(housePool, buildHouse);
        o.position.set(spot.x, BOARD_TOP, spot.z);
        o.rotation.y = faceInward(pos);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/**
 * Run an animation and resolve when it is done.
 *
 * Browsers throttle (or entirely stop) requestAnimationFrame in a hidden tab, which on a
 * phone means the moment a player switches apps the animation queue stops draining and they
 * fall permanently behind the game. So: skip the animation outright when the page is hidden,
 * and keep a timer as a watchdog in case frames dry up mid-way.
 */
function anim(duration, onFrame) {
  if (document.hidden) { onFrame(1); return Promise.resolve(); }
  return new Promise(resolve => {
    const t0 = performance.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(watchdog);
      onFrame(1);
      resolve();
    };
    const watchdog = setTimeout(finish, duration + 400);
    function step(now) {
      if (done) return;
      const t = Math.min(1, (now - t0) / duration);
      onFrame(t);
      if (t < 1) requestAnimationFrame(step);
      else finish();
    }
    requestAnimationFrame(step);
  });
}

/** Hop a piece square by square along `path`. */
export async function animateMove(playerId, path, allPlayers) {
  const e = pieces.get(playerId);
  if (!e || !path?.length) return;

  const steps = path.length;
  const per = steps > 14 ? 55 : steps > 8 ? 78 : 118;
  const hop = steps > 14 ? 0.18 : 0.34;

  sfx.playSteps(steps, per / 1000);

  let from = { x: e.group.position.x, z: e.group.position.z };
  for (let i = 0; i < steps; i++) {
    const target = path[i];
    const crowd = allPlayers ? allPlayers.filter(p => !p.bankrupt && p.pos === target && p.id !== playerId).length : 0;
    const to = pieceSpot(target, crowd, crowd + 1);
    const yaw0 = e.group.rotation.y;
    const yaw1 = faceInward(target);
    const dy = ((yaw1 - yaw0 + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;

    await anim(per, (t) => {
      const k = easeInOut(t);
      e.group.position.x = from.x + (to.x - from.x) * k;
      e.group.position.z = from.z + (to.z - from.z) * k;
      e.group.position.y = BOARD_TOP + Math.sin(Math.PI * t) * hop;
      e.group.rotation.y = yaw0 + dy * k;
    });
    e.group.position.y = BOARD_TOP;
    from = to;
    e.pos = target;
  }
  pulseTile(path[steps - 1]);
}

/** Lift a piece straight to a square without walking there (card moves, jail). */
export async function animateWarp(playerId, pos) {
  const e = pieces.get(playerId);
  if (!e) return;
  const to = pieceSpot(pos, 0, 1);
  const from = { x: e.group.position.x, z: e.group.position.z };
  await anim(430, (t) => {
    const k = easeInOut(t);
    e.group.position.x = from.x + (to.x - from.x) * k;
    e.group.position.z = from.z + (to.z - from.z) * k;
    e.group.position.y = BOARD_TOP + Math.sin(Math.PI * t) * 1.5;
  });
  e.group.position.y = BOARD_TOP;
  e.group.rotation.y = faceInward(pos);
  e.pos = pos;
  pulseTile(pos);
}

/** Small deterministic PRNG, so a seed from the server reproduces the same throw. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Throw the dice and land them showing `values`.
 * `seed` comes from the server, so the tumble is identical on every player's screen rather
 * than just ending on the same numbers.
 */
export async function animateDice(values, seed) {
  const [a, b] = values;
  const rnd = Number.isFinite(seed) ? mulberry32(seed) : Math.random;
  const spots = [{ x: -1.5, z: 2.4 }, { x: 0.5, z: 3.3 }];
  const vals = [a, b];

  sfx.play('dice');

  const starts = dice.map((d, i) => {
    d.visible = true;
    const sx = spots[i].x + (rnd() - 0.5) * 3 - 2.5;
    const sz = spots[i].z + (rnd() - 0.5) * 3 + 3.5;
    d.position.set(sx, 7.5 + rnd() * 1.6, sz);
    d.quaternion.setFromEuler(new THREE.Euler(rnd() * 7, rnd() * 7, rnd() * 7));
    return {
      from: d.position.clone(),
      q0: d.quaternion.clone(),
      spinAxis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
      spin: 9 + rnd() * 7,
    };
  });

  const rest = 0.62 / 2 + BOARD_TOP;
  const targets = dice.map((_, i) =>
    dieTopQuaternion(vals[i], Math.floor(rnd() * 4) * Math.PI / 2));

  // tumble + fall
  await anim(760, (t) => {
    dice.forEach((d, i) => {
      const s = starts[i];
      const k = easeOut(t);
      d.position.x = s.from.x + (spots[i].x - s.from.x) * k;
      d.position.z = s.from.z + (spots[i].z - s.from.z) * k;
      // a bounce: down fast, small rebound near the end
      const fall = 1 - Math.pow(1 - t, 2);
      const bounce = t > 0.82 ? Math.sin((t - 0.82) / 0.18 * Math.PI) * 0.55 : 0;
      d.position.y = s.from.y + (rest - s.from.y) * fall + bounce;
      const q = new THREE.Quaternion().setFromAxisAngle(s.spinAxis, s.spin * t * Math.PI);
      d.quaternion.copy(s.q0).multiply(q);
    });
  });

  sfx.play('diceLand');

  // settle onto the rolled faces
  const q0s = dice.map(d => d.quaternion.clone());
  await anim(290, (t) => {
    const k = easeOut(t);
    dice.forEach((d, i) => {
      d.quaternion.copy(q0s[i]).slerp(targets[i], k);
      d.position.y = rest;
      d.position.x = spots[i].x;
      d.position.z = spots[i].z;
    });
  });
}

export function hideDice() { for (const d of dice) d.visible = false; }

/** A quick ring flash on a square. */
export function pulseTile(pos) {
  const g = tileGeom(pos);
  pulseRing.position.set(g.x, BOARD_TOP + 0.012, g.z);
  const r = Math.max(g.long, g.deep) * 0.5;
  pulseRing.scale.set(r / 0.58, 1, r / 0.58);
  pulseRing.visible = true;
  const m = pulseRing.material;
  anim(700, (t) => { m.opacity = (1 - t) * 0.85; })
    .then(() => { pulseRing.visible = false; m.opacity = 0; });
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

/**
 * @param {'table'|'top'|'mine'} mode
 * @param {number} seatIndex  position of the local player's seat, used by 'mine'
 * @param {number} seatCount
 */
export function setCameraMode(mode, seatIndex = 0, seatCount = 4) {
  camMode = mode;
  if (mode === 'mine') seatAngle = (seatIndex / Math.max(1, seatCount)) * Math.PI * 2;
  const target = presetPosition(mode);
  // Recentre as well: after focusTile() the orbit target is off to one side, and without
  // this the presets come back pointing at the wrong part of the table.
  const from = camera.position.clone();
  const fromT = controls.target.clone();
  const toT = new THREE.Vector3(0, 0.4, 0);
  anim(620, (t) => {
    const k = easeInOut(t);
    camera.position.lerpVectors(from, target, k);
    controls.target.lerpVectors(fromT, toT, k);
    controls.update();
  });
}

export function cycleCamera(seatIndex, seatCount) {
  const order = ['table', 'mine', 'top'];
  const next = order[(order.indexOf(camMode) + 1) % order.length];
  setCameraMode(next, seatIndex, seatCount);
  return next;
}

/** Swing the camera to look at a particular square. */
export function focusTile(pos) {
  const g = tileGeom(pos);
  const dir = new THREE.Vector3(g.x, 0, g.z).normalize();
  const from = camera.position.clone();
  const fromT = controls.target.clone();
  const to = new THREE.Vector3(g.x + dir.x * 8, 11, g.z + dir.z * 8);
  const toT = new THREE.Vector3(g.x, BOARD_TOP, g.z);
  anim(560, (t) => {
    const k = easeInOut(t);
    camera.position.lerpVectors(from, to, k);
    controls.target.lerpVectors(fromT, toT, k);
    controls.update();
  });
}

// ---------------------------------------------------------------------------
// Tapping a square
// ---------------------------------------------------------------------------

export function onTap(cb) { tapHandler = cb; }

function installTap(canvas) {
  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 500;
    down = null;
    if (moved > 9 || !quick || !tapHandler) return;      // that was an orbit drag

    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(boardTop, false)[0];
    if (!hit) return;
    const pos = posFromWorld(hit.point.x, hit.point.z);
    if (pos != null) tapHandler(pos);
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

function tick() {
  if (!running) return;
  const dt = clock.getDelta();
  controls.update();
  // Gentle idle bob on the current player's piece is handled by main.js via setActive.
  if (activePiece) {
    activeT += dt;
    activePiece.position.y = BOARD_TOP + Math.abs(Math.sin(activeT * 2.2)) * 0.07;
  }
  renderer.render(scene, camera);
}

let activePiece = null, activeT = 0;

/** Make the current player's piece bob so it is obvious whose turn it is. */
export function setActivePiece(playerId) {
  if (activePiece) activePiece.position.y = BOARD_TOP;
  const e = playerId ? pieces.get(playerId) : null;
  activePiece = e ? e.group : null;
  activeT = 0;
}

/** Handles for debugging from the console. */
export function debug() { return { scene, camera, renderer, controls, boardTop, pieces, dice }; }

export function dispose() {
  running = false;
  renderer?.setAnimationLoop(null);
  window.removeEventListener('resize', resize);
}

export { BOARD_SIZE, HALF, CORNER, TILE_W, INNER };
