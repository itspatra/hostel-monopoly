// Procedural sound. Every effect is synthesised with the Web Audio API, so the game ships
// with zero audio files — nothing to download, nothing to license, and it works offline.
//
// The palette is deliberately restrained: short, dry, wooden, a bit boardroom-ish. Dice are
// noise bursts through a resonant filter; money is a bell-like FM ping; houses are a knock
// (filtered noise + a pitched thud); jail is detuned square waves.

let ctx = null;
let master = null;
let enabled = true;
let noiseBuf = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { enabled = false; return null; }
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.55;
  // A touch of compression keeps dice clatter from clipping on tablet speakers.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 24; comp.ratio.value = 4;
  comp.attack.value = 0.003; comp.release.value = 0.18;
  master.connect(comp).connect(ctx.destination);

  const len = Math.floor(ctx.sampleRate * 1.2);
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

/** Browsers suspend audio until a gesture; call this from the first tap/click. */
export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
}

export function setEnabled(on) {
  enabled = !!on;
  if (master) master.gain.setTargetAtTime(enabled ? 0.55 : 0, ctx.currentTime, 0.02);
}
export function isEnabled() { return enabled; }

const now = () => ctx.currentTime;
const rnd = (a, b) => a + Math.random() * (b - a);

/** One burst of filtered noise — the building block for clatter and paper. */
function noise(t, dur, { type = 'bandpass', freq = 1400, q = 1.4, gain = 0.3, sweepTo = null } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = rnd(0.85, 1.15);
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + Math.min(0.006, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, rnd(0, 0.5), dur + 0.02);
}

/** A pitched tone with an exponential decay. */
function tone(t, freq, dur, { type = 'sine', gain = 0.22, bend = null, delayG = 0 } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (bend) o.frequency.exponentialRampToValueAtTime(Math.max(20, bend), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  if (delayG > 0) {
    const dl = ctx.createDelay(0.4); dl.delayTime.value = 0.1;
    const dg = ctx.createGain(); dg.gain.value = delayG;
    g.connect(dl).connect(dg).connect(master);
  }
  g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

/** A wooden knock: short noise transient plus a low pitched body. */
function knock(t, pitch = 180, gain = 0.3) {
  noise(t, 0.045, { type: 'bandpass', freq: pitch * 9, q: 1.1, gain: gain * 0.7 });
  tone(t, pitch, 0.1, { type: 'triangle', gain, bend: pitch * 0.55 });
}

const SFX = {
  click:  () => { const t = now(); noise(t, 0.022, { freq: 2600, q: 2, gain: 0.1 }); },

  // Dice tumbling across the board, then settling.
  dice: () => {
    const t = now();
    for (let i = 0; i < 11; i++) {
      const tt = t + i * rnd(0.035, 0.07);
      noise(tt, rnd(0.03, 0.06), { freq: rnd(900, 2600), q: rnd(1.5, 4), gain: rnd(0.1, 0.26) });
      if (i % 3 === 0) tone(tt, rnd(160, 320), 0.05, { type: 'triangle', gain: 0.08, bend: 110 });
    }
  },
  diceLand: () => {
    const t = now();
    knock(t, 150, 0.3);
    knock(t + 0.085, 135, 0.22);
  },

  // One soft tick per square as a token hops around the board.
  step: () => { const t = now(); tone(t, rnd(620, 760), 0.045, { type: 'triangle', gain: 0.085, bend: 440 }); },

  // Money. Up is a bright bell; down is the same idea falling over.
  cashUp: () => {
    const t = now();
    [1318.5, 1760, 2637].forEach((f, i) =>
      tone(t + i * 0.055, f, 0.3, { type: 'sine', gain: 0.14 - i * 0.03, delayG: 0.12 }));
    noise(t, 0.05, { freq: 5200, q: 3, gain: 0.07 });
  },
  cashDown: () => {
    const t = now();
    tone(t, 420, 0.3, { type: 'sine', gain: 0.17, bend: 180 });
    tone(t + 0.04, 300, 0.26, { type: 'triangle', gain: 0.1, bend: 140 });
  },
  bigCash: () => {
    const t = now();
    [523.3, 659.3, 784, 1046.5].forEach((f, i) =>
      tone(t + i * 0.07, f, 0.5, { type: 'sine', gain: 0.15, delayG: 0.16 }));
  },

  // Title deed sliding across the table.
  deed: () => {
    const t = now();
    noise(t, 0.3, { type: 'bandpass', freq: 900, q: 0.8, gain: 0.16, sweepTo: 3600 });
    tone(t + 0.16, 880, 0.14, { type: 'sine', gain: 0.1 });
  },
  card: () => {
    const t = now();
    noise(t, 0.22, { type: 'highpass', freq: 1800, q: 0.7, gain: 0.2, sweepTo: 5200 });
  },

  house: () => { const t = now(); knock(t, 230, 0.3); tone(t + 0.02, 660, 0.1, { type: 'sine', gain: 0.07 }); },
  hotel: () => {
    const t = now();
    knock(t, 150, 0.34);
    [392, 523.3, 659.3].forEach((f, i) => tone(t + 0.05 + i * 0.04, f, 0.34, { type: 'sine', gain: 0.1 }));
  },
  sell: () => { const t = now(); tone(t, 520, 0.14, { type: 'triangle', gain: 0.13, bend: 330 }); noise(t, 0.05, { freq: 1600, gain: 0.08 }); },

  jail: () => {
    const t = now();
    for (const f of [196, 203, 294, 301]) tone(t, f, 0.9, { type: 'square', gain: 0.055, bend: f * 0.9 });
    noise(t, 0.4, { type: 'bandpass', freq: 2400, q: 6, gain: 0.14 });
  },
  free: () => { const t = now(); [659.3, 880].forEach((f, i) => tone(t + i * 0.08, f, 0.3, { type: 'sine', gain: 0.13 })); },

  turn: () => { const t = now(); tone(t, 784, 0.22, { type: 'sine', gain: 0.1 }); tone(t + 0.07, 1046.5, 0.26, { type: 'sine', gain: 0.09 }); },
  youTurn: () => {
    const t = now();
    [659.3, 880, 1174.7].forEach((f, i) => tone(t + i * 0.08, f, 0.34, { type: 'sine', gain: 0.13, delayG: 0.14 }));
  },

  gavel: () => { const t = now(); knock(t, 120, 0.36); knock(t + 0.13, 115, 0.26); },
  bid:   () => { const t = now(); tone(t, 880, 0.1, { type: 'triangle', gain: 0.12 }); },

  error: () => { const t = now(); tone(t, 220, 0.16, { type: 'square', gain: 0.1, bend: 160 }); },

  bankrupt: () => {
    const t = now();
    [440, 349.2, 277.2, 220].forEach((f, i) =>
      tone(t + i * 0.13, f, 0.55, { type: 'triangle', gain: 0.14 }));
  },
  win: () => {
    const t = now();
    const mel = [523.3, 659.3, 784, 1046.5, 1318.5];
    mel.forEach((f, i) => {
      tone(t + i * 0.11, f, 0.6, { type: 'sine', gain: 0.17, delayG: 0.2 });
      tone(t + i * 0.11, f / 2, 0.6, { type: 'triangle', gain: 0.07 });
    });
    noise(t + 0.5, 0.5, { type: 'highpass', freq: 3000, gain: 0.08, sweepTo: 8000 });
  },
  join: () => { const t = now(); [523.3, 784].forEach((f, i) => tone(t + i * 0.07, f, 0.24, { type: 'sine', gain: 0.11 })); },
};

/** Fire a named effect. Unknown names are ignored so callers can stay loose. */
export function play(name) {
  if (!enabled) return;
  const c = ensure();
  if (!c || !SFX[name]) return;
  if (c.state === 'suspended') { c.resume(); return; }
  try { SFX[name](); } catch { /* audio is never worth breaking a turn over */ }
}

/** Tick a token along N squares, spacing the ticks to match the animation. */
export function playSteps(count, perStep = 0.11) {
  if (!enabled || !ensure()) return;
  const n = Math.min(count, 14);
  for (let i = 0; i < n; i++) setTimeout(() => play('step'), i * perStep * 1000);
}
