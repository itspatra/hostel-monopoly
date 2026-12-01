// Hostel Monopoly — the long-lived server.
//
// Use this on your own laptop for LAN play, or on any host that runs a real Node process
// (Render, Fly, Railway, a VPS). It serves the game, exposes the HTTP API, and adds
// websockets on top so moves land instantly with no polling.
//
// Vercel cannot run this file — see api/[...path].js and the README.

import express from 'express';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';

import { handleApi } from './api.js';
import * as R from './rooms.js';
import { store, hasRedis } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;

// `npm run dev:poll` (or TRANSPORT=poll) exercises the serverless code path locally:
// same HTTP API, no websocket, so the Vercel behaviour can be tested without deploying.
const TRANSPORT = (process.env.TRANSPORT === 'poll' || process.argv.includes('--poll'))
  ? 'poll' : 'socket';
R.setPresenceMode(TRANSPORT);

const app = express();
const server = http.createServer(app);

app.use(express.json({ limit: '256kb' }));

// Revalidate the game's own files on every load: this server gets edited and restarted,
// and a stale cached script is far more annoying than one conditional request.
app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0, etag: true }));

// Serve three.js so the game needs no CDN and works offline. Prefer the copy the build
// script puts in public/vendor (that is what gets deployed); fall back to node_modules so
// a fresh clone works with nothing but `npm install`.
const vendored = path.join(ROOT, 'public', 'vendor', 'three');
if (!fs.existsSync(path.join(vendored, 'build', 'three.module.js'))) {
  app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three'),
    { maxAge: '7d', immutable: true }));
}

// ---------------------------------------------------------------------------
// HTTP API — the same handler the serverless deployment uses
// ---------------------------------------------------------------------------

app.all('/api/*', async (req, res) => {
  const parts = req.path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  try {
    const out = await handleApi({
      method: req.method,
      path: parts,
      query: req.query,
      body: req.body || {},
      transport: TRANSPORT,
    });
    res.status(out.status).json(out.body);
  } catch (err) {
    console.error('API error:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// ---------------------------------------------------------------------------
// Websockets (skipped entirely in poll mode)
// ---------------------------------------------------------------------------

if (TRANSPORT === 'socket') {
  const io = new Server(server, { maxHttpBufferSize: 1e6 });

  /** Push the room's current state, plus what just happened, to everyone in it. */
  async function broadcast(code, events = []) {
    const res = await R.getState(code, null);
    if (res.error) return;
    io.to(code).emit('state', { state: res.state, events, version: res.version });
  }

  io.on('connection', (socket) => {
    let code = null;
    let pid = null;

    const fail = (cb, message) => { if (typeof cb === 'function') cb({ error: message }); };

    const seated = (cb, res) => {
      if (res.error) return fail(cb, res.error);
      code = res.code;
      pid = res.playerId;
      socket.join(code);
      cb?.({ ok: true, code, playerId: pid, state: res.state, version: res.version });
      broadcast(code);
    };

    socket.on('createRoom', async (d = {}, cb) => seated(cb, await R.createRoom(d)));
    socket.on('joinRoom', async (d = {}, cb) => seated(cb, await R.joinRoom(d)));
    socket.on('rejoin', async (d = {}, cb) => seated(cb, await R.rejoin(d)));

    // Every in-game move goes through one channel; the engine decides what is legal.
    socket.on('action', async ({ type, payload } = {}, cb) => {
      if (!code || !pid) return fail(cb, 'You are not in a game.');
      if (!R.isAction(type)) return fail(cb, `Unknown action "${type}".`);
      const res = await R.act(code, pid, type, payload || {});
      if (res.error) return fail(cb, res.error);
      cb?.({ ok: true });
      io.to(code).emit('state', { state: res.state, events: res.events, version: res.version });
    });

    socket.on('disconnect', async () => {
      if (!code || !pid) return;
      const held = await io.in(code).fetchSockets();
      if (held.some(s => s.id !== socket.id && s.data?.pid === pid)) return;
      await R.markDisconnected(code, pid);
      broadcast(code);
    });

    socket.on('iam', (id) => { socket.data.pid = id; });
  });
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || [])
      if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

// Binding 0.0.0.0 (the default) is what makes both LAN play and port forwarding work:
// the server answers on every network interface, not just the loopback one.
server.listen(PORT, '0.0.0.0', () => {
  const ips = lanAddresses();
  const lines = [
    '',
    '  ╔══════════════════════════════════════════════╗',
    '  ║   HOSTEL MONOPOLY  ·  server running         ║',
    '  ╚══════════════════════════════════════════════╝',
    '',
    `  On this computer:   http://localhost:${PORT}`,
  ];
  for (const ip of ips) lines.push(`  On the same Wi-Fi:  http://${ip}:${PORT}`);
  lines.push(
    '',
    '  Open that second link on every phone, tablet and PC in the room.',
    '  Opening it with no code shows the games waiting to be joined.',
    '',
    '  Playing with people who are somewhere else?',
    `    1. Forward port ${PORT} (TCP) on your router to ${ips[0] || 'this machine'}:${PORT}`,
    '    2. Find your public address at https://ifconfig.me',
    `    3. Send them  http://<that address>:${PORT}`,
    '  Anyone who can open that link can join a waiting lobby, so only share it with',
    '  people you want in the game, and stop the server when you are done.',
    '',
    `  transport: ${TRANSPORT}   ·   rooms stored in: ${store().kind}${hasRedis() ? '' : ' (this process only)'}`,
    ''
  );
  console.log(lines.join('\n'));
});
