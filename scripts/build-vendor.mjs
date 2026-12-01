// Copies the two three.js files the game uses out of node_modules and into public/, so a
// static host (Vercel, Netlify, GitHub Pages) can serve them. The local Express server
// reads straight from node_modules and does not need this, but running it there too is
// harmless and keeps both paths identical.
//
// Only two files are needed: the three.js module itself, and OrbitControls, which imports
// nothing but 'three' — the import map in index.html resolves that to the copy below.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FROM = path.join(ROOT, 'node_modules', 'three');
const TO = path.join(ROOT, 'public', 'vendor', 'three');

const FILES = [
  'build/three.module.js',
  'examples/jsm/controls/OrbitControls.js',
];

async function main() {
  try {
    await fs.access(path.join(FROM, FILES[0]));
  } catch {
    console.error('three.js is not installed. Run `npm install` first.');
    process.exit(1);
  }

  for (const rel of FILES) {
    const src = path.join(FROM, rel);
    const dst = path.join(TO, rel);
    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.copyFile(src, dst);
    const { size } = await fs.stat(dst);
    console.log(`  vendored  ${rel}  (${Math.round(size / 1024)} KB)`);
  }

  const version = JSON.parse(
    await fs.readFile(path.join(FROM, 'package.json'), 'utf8')).version;
  await fs.writeFile(path.join(TO, 'VERSION.txt'),
    `three ${version}\ncopied by scripts/build-vendor.mjs — do not edit by hand\n`);
  console.log(`  three ${version} ready in public/vendor/three`);
}

main().catch((err) => { console.error(err); process.exit(1); });
