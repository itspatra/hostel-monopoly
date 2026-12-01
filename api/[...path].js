// Vercel entry point.
//
// Vercel runs short-lived functions, so there is no process to hold a websocket open and
// no memory that survives between requests. The game therefore talks over plain HTTP here
// (the client polls) and keeps every room in Redis. Everything below is a thin adapter —
// the actual logic is the same server/ code the websocket server uses.

import { handleApi } from '../server/api.js';
import { setPresenceMode } from '../server/rooms.js';

setPresenceMode('poll');

function readPath(req) {
  // Vercel fills req.query.path for a [...path] route; fall back to the URL if not.
  const q = req.query?.path;
  if (Array.isArray(q)) return q;
  if (typeof q === 'string' && q) return q.split('/');
  const url = new URL(req.url, 'http://localhost');
  return url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
}

function readBody(req) {
  const b = req.body;
  if (!b) return {};
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch { return {}; }
  }
  return b;
}

export default async function handler(req, res) {
  // Polling must never be served from a cache, or players would replay stale turns.
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  try {
    const out = await handleApi({
      method: req.method,
      path: readPath(req),
      query: req.query || {},
      body: readBody(req),
      transport: 'poll',
    });
    res.status(out.status).json(out.body);
  } catch (err) {
    console.error('API error:', err);
    res.status(500).json({ error: 'Server error. Check the deployment logs.' });
  }
}
