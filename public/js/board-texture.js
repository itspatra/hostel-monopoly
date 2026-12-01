// Draws the whole board face into a single 2D canvas, which is then used as the texture for
// the board's top surface. Doing it this way (instead of 40 separate textured tiles) keeps the
// draw-call count tiny — it matters on an iPad — and makes the typography easy to get right.
//
// Coordinate contract (verified against the mesh setup in scene3d.js):
//   canvasX = (worldX + HALF) * K
//   canvasY = (worldZ + HALF) * K
// with the texture at default flipY and the plane rotated -90deg about X. GO therefore sits
// bottom-right, Jail bottom-left, Free Parking top-left, Go To Jail top-right — exactly as on
// a real board.

export const BOARD_SIZE = 20;          // world units, edge to edge
export const HALF = BOARD_SIZE / 2;
export const CORNER = 2.6;             // corner tile, world units
export const TILE_W = (BOARD_SIZE - 2 * CORNER) / 9;
export const INNER = HALF - CORNER;    // 7.4 — where the edge tiles begin
export const BAND_FRAC = 0.30;         // fraction of tile depth taken by the colour band

const CREAM   = '#f6f2e6';
const FELT    = '#cfe3c9';
const INK     = '#17150f';
const INK_SOFT= '#3b372c';
const RED     = '#d8232a';

const FONT_STACK = '"Futura","Avenir Next","Trebuchet MS","Arial Narrow",Arial,sans-serif';
const f = (px, weight = 700) => `${weight} ${px}px ${FONT_STACK}`;

/** Side of the board a position sits on. */
export function sideOf(pos) {
  if (pos === 0)  return 'br';
  if (pos === 10) return 'bl';
  if (pos === 20) return 'tl';
  if (pos === 30) return 'tr';
  if (pos < 10)  return 'bottom';
  if (pos < 20)  return 'left';
  if (pos < 30)  return 'top';
  return 'right';
}

/** Canvas rotation that makes a tile's local +Y point away from the board centre. */
export const ROT = {
  bottom: 0, left: Math.PI / 2, top: Math.PI, right: -Math.PI / 2,
  br: -Math.PI / 4, bl: Math.PI / 4, tl: 3 * Math.PI / 4, tr: -3 * Math.PI / 4,
};

/**
 * Tile geometry in world units.
 * `long` is the tile's extent along its own left-right axis, `deep` from inner to outer edge.
 */
export function tileGeom(pos) {
  const side = sideOf(pos);
  const half = CORNER / 2;
  switch (side) {
    case 'br': return { x:  HALF - half, z:  HALF - half, long: CORNER, deep: CORNER, side };
    case 'bl': return { x: -HALF + half, z:  HALF - half, long: CORNER, deep: CORNER, side };
    case 'tl': return { x: -HALF + half, z: -HALF + half, long: CORNER, deep: CORNER, side };
    case 'tr': return { x:  HALF - half, z: -HALF + half, long: CORNER, deep: CORNER, side };
    case 'bottom': return { x: INNER - (pos - 0.5) * TILE_W,        z:  HALF - half, long: TILE_W, deep: CORNER, side };
    case 'left':   return { x: -HALF + half, z: INNER - (pos - 10.5) * TILE_W,       long: TILE_W, deep: CORNER, side };
    case 'top':    return { x: -INNER + (pos - 20.5) * TILE_W,      z: -HALF + half, long: TILE_W, deep: CORNER, side };
    default:       return { x:  HALF - half, z: -INNER + (pos - 30.5) * TILE_W,      long: TILE_W, deep: CORNER, side };
  }
}

/** Unit vector (x,z) pointing from a tile toward the middle of the board. */
export function inwardOf(pos) {
  switch (sideOf(pos)) {
    case 'bottom': return { x: 0, z: -1 };
    case 'top':    return { x: 0, z:  1 };
    case 'left':   return { x: 1, z:  0 };
    case 'right':  return { x: -1, z: 0 };
    case 'br': return { x: -0.7071, z: -0.7071 };
    case 'bl': return { x:  0.7071, z: -0.7071 };
    case 'tl': return { x:  0.7071, z:  0.7071 };
    default:   return { x: -0.7071, z:  0.7071 };
  }
}

/** Unit vector along the tile's own left-right axis. */
export function axisOf(pos) {
  const s = sideOf(pos);
  if (s === 'bottom' || s === 'top') return { x: 1, z: 0 };
  if (s === 'left' || s === 'right') return { x: 0, z: 1 };
  return { x: 0.7071, z: -0.7071 };
}

/** Which board square is at this world point? Returns null if off the ring. */
export function posFromWorld(x, z) {
  const onRing = Math.abs(x) > INNER || Math.abs(z) > INNER;
  if (!onRing || Math.abs(x) > HALF || Math.abs(z) > HALF) return null;
  const cornerX = Math.abs(x) > INNER, cornerZ = Math.abs(z) > INNER;
  if (cornerX && cornerZ) {
    if (x > 0 && z > 0) return 0;
    if (x < 0 && z > 0) return 10;
    if (x < 0 && z < 0) return 20;
    return 30;
  }
  const clamp = (n) => Math.max(1, Math.min(9, n));
  if (z > INNER)  return clamp(Math.round((INNER - x) / TILE_W + 0.5));
  if (x < -INNER) return 10 + clamp(Math.round((INNER - z) / TILE_W + 0.5));
  if (z < -INNER) return 20 + clamp(Math.round((x + INNER) / TILE_W + 0.5));
  return 30 + clamp(Math.round((z + INNER) / TILE_W + 0.5));
}

// ---------------------------------------------------------------------------
// Text helpers — letter-spacing drawn by hand so it looks identical everywhere.
// ---------------------------------------------------------------------------

function spacedWidth(ctx, text, sp) {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + sp;
  return w - (text.length ? sp : 0);
}

function drawSpaced(ctx, text, cx, y, sp, align = 'center') {
  const total = spacedWidth(ctx, text, sp);
  let x = align === 'center' ? cx - total / 2 : align === 'right' ? cx - total : cx;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + sp;
  }
  ctx.textAlign = prev;
}

/** Break `text` into at most `maxLines` lines that each fit `maxW`. */
function wrap(ctx, text, maxW, sp, maxLines = 3) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (spacedWidth(ctx, test, sp) > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

// ---------------------------------------------------------------------------
// Icons, drawn as vectors so they stay crisp at any texture size.
// ---------------------------------------------------------------------------

function iconTrain(ctx, s, color = INK) {
  ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.07; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.roundRect(-s * 0.42, -s * 0.30, s * 0.70, s * 0.44, s * 0.07); ctx.fill();
  ctx.beginPath(); ctx.roundRect(-s * 0.06, -s * 0.52, s * 0.34, s * 0.30, s * 0.06); ctx.fill();
  // funnel
  ctx.beginPath(); ctx.roundRect(-s * 0.34, -s * 0.52, s * 0.13, s * 0.24, s * 0.04); ctx.fill();
  // wheels
  for (const wx of [-0.26, -0.02, 0.22]) {
    ctx.beginPath(); ctx.arc(s * wx, s * 0.20, s * 0.095, 0, 7); ctx.fill();
  }
  // track
  ctx.beginPath(); ctx.moveTo(-s * 0.52, s * 0.34); ctx.lineTo(s * 0.52, s * 0.34); ctx.stroke();
  ctx.restore();
}

function iconBulb(ctx, s) {
  ctx.save();
  ctx.fillStyle = '#f2c230'; ctx.strokeStyle = INK; ctx.lineWidth = s * 0.055;
  ctx.beginPath(); ctx.arc(0, -s * 0.12, s * 0.30, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9a968c';
  ctx.beginPath(); ctx.roundRect(-s * 0.15, s * 0.14, s * 0.30, s * 0.22, s * 0.04); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#e8a90a'; ctx.lineWidth = s * 0.05; ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.86 + i * Math.PI * 0.43;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * s * 0.40, -s * 0.12 + Math.sin(a) * s * 0.40);
    ctx.lineTo(Math.cos(a) * s * 0.52, -s * 0.12 + Math.sin(a) * s * 0.52);
    ctx.stroke();
  }
  ctx.restore();
}

function iconTap(ctx, s) {
  ctx.save();
  ctx.fillStyle = '#7fa8c4'; ctx.strokeStyle = INK; ctx.lineWidth = s * 0.055;
  ctx.beginPath(); ctx.roundRect(-s * 0.36, -s * 0.34, s * 0.46, s * 0.20, s * 0.05); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(-s * 0.12, -s * 0.16, s * 0.18, s * 0.26, s * 0.04); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#4aa3dd';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.arc(-s * 0.03, s * 0.18 + i * s * 0.14, s * 0.055, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function iconChest(ctx, s) {
  ctx.save();
  ctx.fillStyle = '#c89a4e'; ctx.strokeStyle = INK; ctx.lineWidth = s * 0.06;
  ctx.beginPath(); ctx.roundRect(-s * 0.42, -s * 0.06, s * 0.84, s * 0.40, s * 0.05); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e0b263';
  ctx.beginPath();
  ctx.moveTo(-s * 0.42, -s * 0.06);
  ctx.arc(0, -s * 0.06, s * 0.42, Math.PI, 0);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#8a6a2a';
  ctx.beginPath(); ctx.roundRect(-s * 0.07, -s * 0.14, s * 0.14, s * 0.22, s * 0.03); ctx.fill();
  ctx.restore();
}

function iconArrow(ctx, s, color = RED) {
  ctx.save(); ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-s * 0.5, 0);
  ctx.lineTo(-s * 0.16, -s * 0.30);
  ctx.lineTo(-s * 0.16, -s * 0.11);
  ctx.lineTo(s * 0.5, -s * 0.11);
  ctx.lineTo(s * 0.5, s * 0.11);
  ctx.lineTo(-s * 0.16, s * 0.11);
  ctx.lineTo(-s * 0.16, s * 0.30);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function iconCar(ctx, s) {
  ctx.save();
  ctx.fillStyle = RED; ctx.strokeStyle = INK; ctx.lineWidth = s * 0.05;
  ctx.beginPath(); ctx.roundRect(-s * 0.48, -s * 0.04, s * 0.96, s * 0.26, s * 0.08); ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.26, -s * 0.04);
  ctx.lineTo(-s * 0.14, -s * 0.30);
  ctx.lineTo(s * 0.20, -s * 0.30);
  ctx.lineTo(s * 0.30, -s * 0.04);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK;
  for (const wx of [-0.28, 0.28]) { ctx.beginPath(); ctx.arc(s * wx, s * 0.24, s * 0.115, 0, 7); ctx.fill(); }
  ctx.restore();
}

function iconCop(ctx, s) {
  ctx.save();
  ctx.strokeStyle = INK; ctx.fillStyle = '#2b4b8c'; ctx.lineWidth = s * 0.05;
  // body
  ctx.beginPath(); ctx.roundRect(-s * 0.20, -s * 0.06, s * 0.40, s * 0.42, s * 0.08); ctx.fill(); ctx.stroke();
  // head
  ctx.fillStyle = '#e8c9a0';
  ctx.beginPath(); ctx.arc(0, -s * 0.22, s * 0.155, 0, 7); ctx.fill(); ctx.stroke();
  // cap
  ctx.fillStyle = '#1d3465';
  ctx.beginPath(); ctx.arc(0, -s * 0.26, s * 0.17, Math.PI, 0); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(-s * 0.22, -s * 0.28, s * 0.44, s * 0.06, s * 0.03); ctx.fill(); ctx.stroke();
  // pointing arm
  ctx.strokeStyle = '#e8c9a0'; ctx.lineWidth = s * 0.10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(s * 0.14, s * 0.02); ctx.lineTo(s * 0.44, -s * 0.10); ctx.stroke();
  ctx.restore();
}

function iconBars(ctx, s) {
  ctx.save();
  ctx.strokeStyle = INK; ctx.lineWidth = s * 0.075; ctx.lineCap = 'round';
  ctx.strokeRect(-s * 0.40, -s * 0.34, s * 0.80, s * 0.68);
  for (const bx of [-0.20, 0, 0.20]) {
    ctx.beginPath(); ctx.moveTo(s * bx, -s * 0.34); ctx.lineTo(s * bx, s * 0.34); ctx.stroke();
  }
  ctx.restore();
}

function iconDiamond(ctx, s) {
  ctx.save();
  ctx.fillStyle = '#5ac8e8'; ctx.strokeStyle = INK; ctx.lineWidth = s * 0.055;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.34); ctx.lineTo(s * 0.30, -s * 0.06);
  ctx.lineTo(0, s * 0.34); ctx.lineTo(-s * 0.30, -s * 0.06);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-s * 0.30, -s * 0.06); ctx.lineTo(s * 0.30, -s * 0.06); ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// The board face
// ---------------------------------------------------------------------------

/**
 * @param {object} data  { board, groups } from /api/board
 * @param {number} size  texture edge in pixels
 * @returns {HTMLCanvasElement}
 */
export function drawBoard(data, size = 2560) {
  const { board, groups } = data;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const K = size / BOARD_SIZE;                 // world unit -> px
  const toX = (x) => (x + HALF) * K;
  const toY = (z) => (z + HALF) * K;

  // --- felt field ---------------------------------------------------------
  ctx.fillStyle = FELT;
  ctx.fillRect(0, 0, size, size);

  // subtle paper grain so the big flat area is not dead
  ctx.save();
  ctx.globalAlpha = 0.04;
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#000000';
    const r = Math.random() * 1.8 * (K / 128) + 0.4;
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, r, 0, 7);
    ctx.fill();
  }
  ctx.restore();

  drawCentre(ctx, size, K);

  // --- the ring of tiles --------------------------------------------------
  const innerPx = INNER * K;
  const cornerPx = CORNER * K;

  for (const sp of board) {
    const g = tileGeom(sp.pos);
    const cx = toX(g.x), cy = toY(g.z);
    const w = g.long * K, h = g.deep * K;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ROT[g.side]);

    const isCorner = g.side.length === 2;
    if (isCorner) drawCorner(ctx, sp, w, h);
    else drawTile(ctx, sp, groups, w, h);

    ctx.restore();
  }

  // crisp outlines for the board edge and the inner boundary
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, K * 0.035);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth);
  ctx.lineWidth = Math.max(2, K * 0.03);
  ctx.strokeRect(size / 2 - innerPx, size / 2 - innerPx, innerPx * 2, innerPx * 2);
  void cornerPx;

  return cv;
}

/** One edge tile, drawn in local coords: x in [-w/2,w/2], y in [-h/2,h/2], +y = outward. */
function drawTile(ctx, sp, groups, w, h) {
  const S = Math.min(w, h);                 // scale reference for icons
  ctx.fillStyle = CREAM;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, S * 0.022);
  ctx.strokeRect(-w / 2, -h / 2, w, h);

  const bandH = h * BAND_FRAC;
  const topOfText = -h / 2 + (sp.group ? bandH : 0);

  if (sp.group) {
    ctx.fillStyle = groups[sp.group].color;
    ctx.fillRect(-w / 2, -h / 2, w, bandH);
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, S * 0.022);
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2 + bandH); ctx.lineTo(w / 2, -h / 2 + bandH);
    ctx.stroke();
    ctx.strokeRect(-w / 2, -h / 2, w, bandH);
  }

  ctx.fillStyle = INK;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';

  const nameSize = w * 0.125;
  const sp1 = w * 0.012;
  const pad = w * 0.09;

  const label = (text, size, yTop, maxLines = 3) => {
    ctx.font = f(size, 700);
    const lines = wrap(ctx, text.toUpperCase(), w - pad * 2, sp1, maxLines);
    const lh = size * 1.16;
    lines.forEach((ln, i) => drawSpaced(ctx, ln, 0, yTop + i * lh, sp1));
    return yTop + lines.length * lh;
  };

  const price = (amount) => {
    ctx.font = f(w * 0.125, 700);
    drawSpaced(ctx, `$${amount}`, 0, h / 2 - w * 0.19, w * 0.016);
  };

  switch (sp.type) {
    case 'street': {
      label(sp.name, nameSize, topOfText + h * 0.055, 3);
      price(sp.price);
      break;
    }
    case 'railroad': {
      ctx.save();
      ctx.translate(0, -h * 0.03);
      iconTrain(ctx, S * 0.72);
      ctx.restore();
      label(sp.short || sp.name, w * 0.115, -h / 2 + h * 0.055, 2);
      price(sp.price);
      break;
    }
    case 'utility': {
      label(sp.name, w * 0.115, -h / 2 + h * 0.055, 2);
      ctx.save();
      ctx.translate(0, h * 0.06);
      if (sp.pos === 12) iconBulb(ctx, S * 0.62); else iconTap(ctx, S * 0.62);
      ctx.restore();
      price(sp.price);
      break;
    }
    case 'chance': {
      ctx.save();
      ctx.fillStyle = '#e8601c';
      ctx.font = f(h * 0.62, 800);
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, h * 0.04);
      ctx.restore();
      ctx.fillStyle = INK;
      label('Chance', w * 0.125, -h / 2 + h * 0.055, 1);
      break;
    }
    case 'chest': {
      label('Community Chest', w * 0.105, -h / 2 + h * 0.05, 2);
      ctx.save(); ctx.translate(0, h * 0.11); iconChest(ctx, S * 0.58); ctx.restore();
      break;
    }
    case 'tax': {
      if (sp.taxKind === 'luxury') {
        label('Luxury Tax', w * 0.115, -h / 2 + h * 0.055, 2);
        ctx.save(); ctx.translate(0, h * 0.05); iconDiamond(ctx, S * 0.6); ctx.restore();
      } else {
        label('Income Tax', w * 0.115, -h / 2 + h * 0.055, 2);
        ctx.save();
        ctx.fillStyle = INK_SOFT;
        ctx.font = f(w * 0.30, 800);
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, h * 0.04);
        ctx.restore();
      }
      ctx.fillStyle = INK;
      ctx.font = f(w * 0.10, 700);
      drawSpaced(ctx, `PAY $${sp.amount}`, 0, h / 2 - w * 0.17, w * 0.012);
      break;
    }
  }
}

/** A corner tile. Local +y points diagonally outward. */
function drawCorner(ctx, sp, w, h) {
  const S = w;
  ctx.fillStyle = CREAM;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, S * 0.018);
  ctx.strokeRect(-w / 2, -h / 2, w, h);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;

  const title = (text, size, y, sp2 = S * 0.012) => {
    ctx.font = f(size, 800);
    drawSpaced(ctx, text.toUpperCase(), 0, y, sp2);
  };
  const sub = (text, size, y) => {
    ctx.font = f(size, 700);
    const lines = wrap(ctx, text.toUpperCase(), w * 0.88, S * 0.008, 3);
    lines.forEach((ln, i) => drawSpaced(ctx, ln, 0, y + i * size * 1.2, S * 0.008));
  };

  switch (sp.pos) {
    case 0: {       // GO
      ctx.fillStyle = INK;
      sub('Collect $200 salary as you pass', S * 0.082, -S * 0.34);
      ctx.save();
      ctx.translate(0, S * 0.06);
      ctx.fillStyle = RED;
      ctx.font = f(S * 0.40, 800);
      drawSpaced(ctx, 'GO', 0, 0, S * 0.03);
      ctx.restore();
      ctx.save(); ctx.translate(0, S * 0.34); iconArrow(ctx, S * 0.62); ctx.restore();
      break;
    }
    case 10: {      // Jail / Just Visiting
      ctx.fillStyle = INK;
      title('In Jail', S * 0.115, -S * 0.40);
      ctx.save(); ctx.translate(0, -S * 0.04); iconBars(ctx, S * 0.78); ctx.restore();
      title('Just Visiting', S * 0.105, S * 0.40);
      break;
    }
    case 20: {      // Free Parking
      title('Free', S * 0.17, -S * 0.34);
      ctx.save(); ctx.translate(0, S * 0.03); iconCar(ctx, S * 0.70); ctx.restore();
      title('Parking', S * 0.17, S * 0.36);
      break;
    }
    case 30: {      // Go To Jail
      title('Go To', S * 0.145, -S * 0.36);
      ctx.save(); ctx.translate(0, S * 0.02); iconCop(ctx, S * 0.72); ctx.restore();
      title('Jail', S * 0.145, S * 0.38);
      break;
    }
  }
}

/** The middle of the board: the wordmark plus the two card wells. */
function drawCentre(ctx, size, K) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(-Math.PI / 4);

  // --- card wells -------------------------------------------------------
  const cw = 3.5 * K, ch = 2.3 * K;
  const well = (x, y, fill, text, lines) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.beginPath(); ctx.roundRect(-cw / 2 + K * 0.08, -ch / 2 + K * 0.08, cw, ch, K * 0.12); ctx.fill();
    ctx.fillStyle = fill;
    ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, K * 0.028);
    ctx.beginPath(); ctx.roundRect(-cw / 2, -ch / 2, cw, ch, K * 0.12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (text) {
      ctx.font = f(K * 0.62, 800);
      drawSpaced(ctx, text, 0, 0, K * 0.03);
    }
    if (lines) {
      ctx.font = f(K * 0.21, 800);
      lines.forEach((ln, i) =>
        drawSpaced(ctx, ln, 0, (i - (lines.length - 1) / 2) * K * 0.30, K * 0.03));
    }
    ctx.restore();
  };

  well(-2.9 * K, -2.5 * K, '#f6a24a', '?', null);
  well(2.9 * K, 2.5 * K, '#8fd0f0', null, ['COMMUNITY', 'CHEST']);

  // --- wordmark ---------------------------------------------------------
  const bw = 11.4 * K, bh = 1.95 * K;
  ctx.save();
  ctx.rotate(Math.PI / 4);                      // level the banner against the board
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.roundRect(-bw / 2 + K * 0.1, -bh / 2 + K * 0.12, bw, bh, K * 0.1); ctx.fill();
  ctx.fillStyle = RED;
  ctx.strokeStyle = '#8c1317'; ctx.lineWidth = Math.max(2, K * 0.03);
  ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, K * 0.1); ctx.fill(); ctx.stroke();

  ctx.fillStyle = '#fffaf0';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = f(bh * 0.60, 800);
  drawSpaced(ctx, 'MONOPOLY', 0, bh * 0.02, bh * 0.085);
  ctx.restore();

  // "HOSTEL EDITION" under the banner
  ctx.save();
  ctx.translate(0, bh * 0.95);
  ctx.fillStyle = 'rgba(20,18,13,0.55)';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = f(K * 0.30, 700);
  drawSpaced(ctx, 'HOSTEL EDITION', 0, 0, K * 0.12);
  ctx.restore();

  ctx.restore();
}
