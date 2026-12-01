// The ten playing pieces, built from primitives so nothing has to be downloaded.
// Each is modelled to read clearly from a steep camera angle: distinct silhouette first,
// detail second. Everything fits inside roughly 0.55 wide x 0.8 tall world units.

import * as THREE from 'three';

const cache = new Map();   // geometry reuse across players

function geo(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

const BOX = (w, h, d) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const CYL = (rt, rb, h, s = 16) => geo(`c${rt},${rb},${h},${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const SPH = (r, s = 16) => geo(`s${r},${s}`, () => new THREE.SphereGeometry(r, s, Math.max(8, s / 2)));
const CONE = (r, h, s = 16) => geo(`n${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s));
const TOR = (r, t) => geo(`t${r},${t}`, () => new THREE.TorusGeometry(r, t, 8, 24));

/** @returns {THREE.Group} */
export function buildPiece(tokenId, colorHex) {
  const body = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex), metalness: 0.45, roughness: 0.35,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex).multiplyScalar(0.55), metalness: 0.5, roughness: 0.4,
  });
  const light = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex).lerp(new THREE.Color('#ffffff'), 0.45),
    metalness: 0.3, roughness: 0.45,
  });

  const g = new THREE.Group();
  const add = (geometry, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    g.add(m);
    return m;
  };

  // Every piece stands on a coloured disc so you can tell players apart instantly.
  add(CYL(0.30, 0.33, 0.055, 24), dark, 0, 0.028, 0);
  add(TOR(0.31, 0.013), light, 0, 0.058, 0, Math.PI / 2);

  switch (tokenId) {
    case 'hat':
      add(CYL(0.295, 0.305, 0.045, 24), body, 0, 0.085, 0);     // brim
      add(CYL(0.165, 0.175, 0.34, 20), body, 0, 0.28, 0);       // crown
      add(CYL(0.182, 0.182, 0.055, 20), dark, 0, 0.145, 0);     // band
      add(CYL(0.168, 0.168, 0.02, 20), light, 0, 0.452, 0);
      break;

    case 'car':
      add(BOX(0.46, 0.115, 0.23), body, 0, 0.145, 0);
      add(BOX(0.21, 0.105, 0.19), light, -0.02, 0.252, 0);
      add(CONE(0.11, 0.14, 4), body, 0.26, 0.145, 0, 0, Math.PI / 4, Math.PI / 2);
      for (const [x, z] of [[-0.15, 0.125], [-0.15, -0.125], [0.15, 0.125], [0.15, -0.125]])
        add(CYL(0.072, 0.072, 0.05, 14), dark, x, 0.10, z, Math.PI / 2);
      break;

    case 'dog':
      add(BOX(0.34, 0.145, 0.145), body, -0.02, 0.235, 0);
      add(SPH(0.105), body, 0.195, 0.30, 0);
      add(BOX(0.085, 0.065, 0.10), body, 0.265, 0.265, 0);       // snout
      add(CONE(0.045, 0.085, 4), light, 0.165, 0.395, 0.055, 0, Math.PI / 4);
      add(CONE(0.045, 0.085, 4), light, 0.165, 0.395, -0.055, 0, Math.PI / 4);
      add(CYL(0.022, 0.03, 0.17, 10), body, -0.20, 0.30, 0, 0, 0, Math.PI / 3.4);
      for (const [x, z] of [[-0.11, 0.065], [-0.11, -0.065], [0.10, 0.065], [0.10, -0.065]])
        add(CYL(0.032, 0.032, 0.16, 10), dark, x, 0.085, z);
      break;

    case 'ship':
      add(BOX(0.48, 0.12, 0.19), body, 0, 0.125, 0);
      add(CONE(0.095, 0.16, 4), body, 0.28, 0.125, 0, 0, Math.PI / 4, -Math.PI / 2);
      add(BOX(0.20, 0.09, 0.15), light, -0.03, 0.23, 0);
      add(CYL(0.048, 0.055, 0.17, 12), dark, -0.03, 0.36, 0);
      add(CYL(0.015, 0.015, 0.30, 8), light, 0.16, 0.40, 0);     // mast
      break;

    case 'boot':
      add(BOX(0.36, 0.13, 0.17), body, 0.03, 0.125, 0);
      add(BOX(0.165, 0.32, 0.165), body, -0.09, 0.30, 0);
      add(BOX(0.38, 0.045, 0.19), dark, 0.03, 0.075, 0);         // sole
      add(TOR(0.085, 0.016), light, -0.09, 0.455, 0, Math.PI / 2);
      break;

    case 'thimble':
      add(CYL(0.175, 0.225, 0.34, 22), body, 0, 0.225, 0);
      add(SPH(0.175, 20), body, 0, 0.395, 0);
      add(TOR(0.228, 0.018), dark, 0, 0.075, 0, Math.PI / 2);
      break;

    case 'barrow':
      add(BOX(0.30, 0.17, 0.22), body, -0.02, 0.26, 0);
      add(CYL(0.10, 0.10, 0.045, 14), dark, 0.22, 0.125, 0, Math.PI / 2);
      add(CYL(0.018, 0.018, 0.34, 8), light, -0.16, 0.26, 0.085, 0, 0, Math.PI / 2.6);
      add(CYL(0.018, 0.018, 0.34, 8), light, -0.16, 0.26, -0.085, 0, 0, Math.PI / 2.6);
      add(CYL(0.02, 0.02, 0.17, 8), dark, 0.06, 0.125, 0, Math.PI / 2);
      break;

    case 'iron':
      add(CYL(0.10, 0.26, 0.17, 4), body, 0, 0.17, 0, 0, Math.PI / 4);
      add(TOR(0.11, 0.028), body, 0, 0.345, 0, 0, 0, Math.PI / 2);
      add(CYL(0.24, 0.26, 0.04, 4), dark, 0, 0.09, 0, 0, Math.PI / 4);
      break;

    case 'cat':
      add(BOX(0.28, 0.145, 0.135), body, -0.03, 0.225, 0);
      add(SPH(0.10), body, 0.155, 0.32, 0);
      add(CONE(0.045, 0.08, 4), light, 0.125, 0.41, 0.05, 0, Math.PI / 4);
      add(CONE(0.045, 0.08, 4), light, 0.125, 0.41, -0.05, 0, Math.PI / 4);
      add(CYL(0.022, 0.028, 0.22, 10), body, -0.20, 0.33, 0, 0, 0, Math.PI / 5);
      for (const [x, z] of [[-0.09, 0.055], [-0.09, -0.055], [0.06, 0.055], [0.06, -0.055]])
        add(CYL(0.028, 0.028, 0.15, 10), dark, x, 0.08, z);
      break;

    case 'duck':
    default:
      add(SPH(0.18, 20), body, -0.02, 0.215, 0);
      add(SPH(0.115, 18), body, 0.13, 0.385, 0);
      add(CONE(0.06, 0.11, 10), light, 0.235, 0.365, 0, 0, 0, -Math.PI / 2);
      add(CYL(0.03, 0.05, 0.14, 4), body, -0.17, 0.27, 0, 0, Math.PI / 4, -Math.PI / 4);
      break;
  }
  return g;
}

/** A house: small box with a pyramid roof. */
export function buildHouse() {
  const g = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ color: '#1f9b52', roughness: 0.55, metalness: 0.05 });
  const roof = new THREE.MeshStandardMaterial({ color: '#157a3e', roughness: 0.5, metalness: 0.05 });
  const b = new THREE.Mesh(BOX(0.25, 0.17, 0.25), wall);
  b.position.y = 0.085; b.castShadow = true; g.add(b);
  const r = new THREE.Mesh(CONE(0.205, 0.13, 4), roof);
  r.position.y = 0.235; r.rotation.y = Math.PI / 4; r.castShadow = true; g.add(r);
  return g;
}

/** A hotel: a longer block, Monopoly red. */
export function buildHotel() {
  const g = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ color: '#d8232a', roughness: 0.5, metalness: 0.06 });
  const roof = new THREE.MeshStandardMaterial({ color: '#a4171d', roughness: 0.5, metalness: 0.06 });
  const b = new THREE.Mesh(BOX(0.56, 0.21, 0.27), wall);
  b.position.y = 0.105; b.castShadow = true; g.add(b);
  const r = new THREE.Mesh(BOX(0.60, 0.07, 0.31), roof);
  r.position.y = 0.245; r.castShadow = true; g.add(r);
  const t = new THREE.Mesh(BOX(0.16, 0.10, 0.16), wall);
  t.position.set(0.14, 0.32, 0); t.castShadow = true; g.add(t);
  return g;
}

/** Six canvas textures for a die, pips arranged so opposite faces sum to seven. */
function pipTexture(value, px = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const c = cv.getContext('2d');
  c.fillStyle = '#f7f4ea';
  c.fillRect(0, 0, px, px);
  // soft inner shading so the faces are not flat white
  const grd = c.createRadialGradient(px * 0.4, px * 0.35, px * 0.1, px * 0.5, px * 0.5, px * 0.75);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(1, 'rgba(188,182,164,0.55)');
  c.fillStyle = grd;
  c.fillRect(0, 0, px, px);

  const L = px * 0.27, M = px * 0.5, R = px * 0.73, r = px * 0.082;
  const layouts = {
    1: [[M, M]],
    2: [[L, L], [R, R]],
    3: [[L, L], [M, M], [R, R]],
    4: [[L, L], [R, L], [L, R], [R, R]],
    5: [[L, L], [R, L], [M, M], [L, R], [R, R]],
    6: [[L, L], [R, L], [L, M], [R, M], [L, R], [R, R]],
  };
  for (const [x, y] of layouts[value]) {
    c.fillStyle = 'rgba(0,0,0,0.22)';
    c.beginPath(); c.arc(x + r * 0.16, y + r * 0.2, r, 0, 7); c.fill();
    c.fillStyle = '#1a1712';
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = 4;
  return t;
}

/** A die. Face order matches BoxGeometry: +X,-X,+Y,-Y,+Z,-Z = 1,6,2,5,3,4. */
export function buildDie(size = 0.62) {
  const vals = [1, 6, 2, 5, 3, 4];
  const mats = vals.map(v => new THREE.MeshStandardMaterial({
    map: pipTexture(v), roughness: 0.35, metalness: 0.02,
  }));
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size, 2, 2, 2), mats);
  m.castShadow = true;
  return m;
}

/** Rotation that brings `value` to the top face, given the face order above. */
export function dieTopQuaternion(value, spin = 0) {
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  switch (value) {
    case 1: e.set(0, 0, -Math.PI / 2); break;   // +X up
    case 6: e.set(0, 0, Math.PI / 2); break;    // -X up
    case 2: e.set(0, 0, 0); break;              // +Y already up
    case 5: e.set(Math.PI, 0, 0); break;        // -Y up
    case 3: e.set(-Math.PI / 2, 0, 0); break;   // +Z up
    default: e.set(Math.PI / 2, 0, 0); break;   // -Z up
  }
  q.setFromEuler(e);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin);
  return yaw.multiply(q);
}
