// Flat 2D versions of the ten pieces, for the token picker and the player cards.
// Same silhouettes as the 3D models in pieces.js, so a player recognises their piece
// in the HUD and on the board.

const DRAW = {
  hat(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath(); c.roundRect(-s * 0.19, -s * 0.40, s * 0.38, s * 0.50, s * 0.04); c.fill();
    c.fillStyle = dark;
    c.beginPath(); c.roundRect(-s * 0.21, -s * 0.06, s * 0.42, s * 0.09, s * 0.03); c.fill();
    c.fillStyle = col;
    c.beginPath(); c.roundRect(-s * 0.44, s * 0.04, s * 0.88, s * 0.11, s * 0.05); c.fill();
  },
  car(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath(); c.roundRect(-s * 0.46, -s * 0.06, s * 0.92, s * 0.26, s * 0.08); c.fill();
    c.beginPath();
    c.moveTo(-s * 0.24, -s * 0.06); c.lineTo(-s * 0.13, -s * 0.33);
    c.lineTo(s * 0.19, -s * 0.33); c.lineTo(s * 0.28, -s * 0.06);
    c.closePath(); c.fill();
    c.fillStyle = dark;
    for (const x of [-0.26, 0.26]) { c.beginPath(); c.arc(s * x, s * 0.23, s * 0.12, 0, 7); c.fill(); }
  },
  dog(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath(); c.roundRect(-s * 0.36, -s * 0.10, s * 0.56, s * 0.26, s * 0.09); c.fill();
    c.beginPath(); c.arc(s * 0.27, -s * 0.12, s * 0.16, 0, 7); c.fill();
    c.beginPath(); c.roundRect(s * 0.33, -s * 0.09, s * 0.17, s * 0.13, s * 0.04); c.fill();
    c.beginPath(); c.moveTo(s * 0.19, -s * 0.24); c.lineTo(s * 0.24, -s * 0.44); c.lineTo(s * 0.33, -s * 0.26); c.closePath(); c.fill();
    c.strokeStyle = col; c.lineWidth = s * 0.07; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-s * 0.36, -s * 0.04); c.lineTo(-s * 0.48, -s * 0.26); c.stroke();
    c.fillStyle = dark;
    for (const x of [-0.26, -0.08, 0.06]) { c.beginPath(); c.roundRect(s * x, s * 0.14, s * 0.09, s * 0.26, s * 0.04); c.fill(); }
  },
  ship(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(-s * 0.46, s * 0.02); c.lineTo(s * 0.48, s * 0.02);
    c.lineTo(s * 0.30, s * 0.26); c.lineTo(-s * 0.30, s * 0.26);
    c.closePath(); c.fill();
    c.beginPath(); c.roundRect(-s * 0.20, -s * 0.16, s * 0.34, s * 0.19, s * 0.04); c.fill();
    c.fillStyle = dark;
    c.beginPath(); c.roundRect(-s * 0.10, -s * 0.42, s * 0.13, s * 0.27, s * 0.04); c.fill();
    c.strokeStyle = col; c.lineWidth = s * 0.05;
    c.beginPath(); c.moveTo(s * 0.26, -s * 0.44); c.lineTo(s * 0.26, s * 0.0); c.stroke();
  },
  boot(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath(); c.roundRect(-s * 0.30, -s * 0.44, s * 0.30, s * 0.58, s * 0.06); c.fill();
    c.beginPath(); c.roundRect(-s * 0.30, s * 0.00, s * 0.70, s * 0.20, s * 0.07); c.fill();
    c.fillStyle = dark;
    c.beginPath(); c.roundRect(-s * 0.34, s * 0.18, s * 0.76, s * 0.10, s * 0.04); c.fill();
  },
  thimble(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(-s * 0.20, -s * 0.22); c.lineTo(s * 0.20, -s * 0.22);
    c.lineTo(s * 0.27, s * 0.30); c.lineTo(-s * 0.27, s * 0.30);
    c.closePath(); c.fill();
    c.beginPath(); c.arc(0, -s * 0.22, s * 0.20, Math.PI, 0); c.fill();
    c.fillStyle = dark;
    c.beginPath(); c.roundRect(-s * 0.29, s * 0.22, s * 0.58, s * 0.11, s * 0.04); c.fill();
  },
  barrow(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(-s * 0.32, -s * 0.22); c.lineTo(s * 0.26, -s * 0.22);
    c.lineTo(s * 0.16, s * 0.10); c.lineTo(-s * 0.22, s * 0.10);
    c.closePath(); c.fill();
    c.strokeStyle = col; c.lineWidth = s * 0.07; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-s * 0.28, -s * 0.04); c.lineTo(-s * 0.50, s * 0.22); c.stroke();
    c.fillStyle = dark;
    c.beginPath(); c.arc(s * 0.22, s * 0.26, s * 0.16, 0, 7); c.fill();
  },
  iron(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(-s * 0.42, s * 0.22); c.lineTo(s * 0.40, s * 0.08);
    c.lineTo(s * 0.26, -s * 0.10); c.lineTo(-s * 0.36, -s * 0.06);
    c.closePath(); c.fill();
    c.strokeStyle = col; c.lineWidth = s * 0.09; c.lineCap = 'round';
    c.beginPath(); c.arc(-s * 0.02, -s * 0.18, s * 0.22, Math.PI * 0.95, Math.PI * 2.05); c.stroke();
    c.fillStyle = dark;
    c.beginPath(); c.roundRect(-s * 0.44, s * 0.20, s * 0.86, s * 0.09, s * 0.04); c.fill();
  },
  cat(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath(); c.roundRect(-s * 0.34, -s * 0.06, s * 0.50, s * 0.24, s * 0.10); c.fill();
    c.beginPath(); c.arc(s * 0.22, -s * 0.16, s * 0.16, 0, 7); c.fill();
    c.beginPath(); c.moveTo(s * 0.10, -s * 0.28); c.lineTo(s * 0.13, -s * 0.46); c.lineTo(s * 0.24, -s * 0.31); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(s * 0.28, -s * 0.30); c.lineTo(s * 0.37, -s * 0.45); c.lineTo(s * 0.37, -s * 0.26); c.closePath(); c.fill();
    c.strokeStyle = col; c.lineWidth = s * 0.07; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-s * 0.32, s * 0.02); c.quadraticCurveTo(-s * 0.52, -s * 0.10, -s * 0.44, -s * 0.32); c.stroke();
    c.fillStyle = dark;
    for (const x of [-0.24, -0.06, 0.06]) { c.beginPath(); c.roundRect(s * x, s * 0.16, s * 0.08, s * 0.24, s * 0.04); c.fill(); }
  },
  duck(c, s, col, dark) {
    c.fillStyle = col;
    c.beginPath(); c.ellipse(-s * 0.04, s * 0.10, s * 0.34, s * 0.24, 0, 0, 7); c.fill();
    c.beginPath(); c.arc(s * 0.19, -s * 0.20, s * 0.19, 0, 7); c.fill();
    c.fillStyle = '#f0a01e';
    c.beginPath();
    c.moveTo(s * 0.34, -s * 0.22); c.lineTo(s * 0.52, -s * 0.15);
    c.lineTo(s * 0.34, -s * 0.07); c.closePath(); c.fill();
    c.fillStyle = dark;
    c.beginPath(); c.ellipse(-s * 0.22, s * 0.06, s * 0.14, s * 0.18, -0.3, 0, 7); c.fill();
  },
};

/**
 * Draw a piece into a canvas element.
 * @param {HTMLCanvasElement} canvas
 * @param {string} tokenId
 * @param {string} color
 */
export function drawTokenIcon(canvas, tokenId, color) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const css = canvas.clientWidth || 32;
  canvas.width = canvas.height = Math.round(css * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, css, css);
  c.save();
  c.translate(css / 2, css / 2);

  const s = css * 0.9;
  const dark = shade(color, -0.35);
  (DRAW[tokenId] || DRAW.duck)(c, s, color, dark);
  c.restore();
}

function shade(hex, amt) {
  const n = parseInt(hex.replace('#', ''), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Convenience: build a fresh canvas with a piece already drawn on it. */
export function tokenCanvas(tokenId, color, px = 30) {
  const cv = document.createElement('canvas');
  cv.style.width = cv.style.height = `${px}px`;
  // clientWidth is 0 until it is in the DOM, so size it directly here.
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = cv.height = Math.round(px * dpr);
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.save();
  c.translate(px / 2, px / 2);
  (DRAW[tokenId] || DRAW.duck)(c, px * 0.9, color, shade(color, -0.35));
  c.restore();
  return cv;
}
