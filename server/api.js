// The HTTP API, written once and adapted twice: Express mounts it in server/index.js,
// and Vercel mounts it in api/[...path].js. Keeping it in one place means the hosted game
// and the one on your laptop cannot behave differently.

import * as R from './rooms.js';
import { store, hasRedis, isServerless, configProblem } from './store.js';

const ok = (body) => ({ status: 200, body });
const bad = (status, error) => ({ status, body: { error } });

/**
 * @param {object} req
 * @param {string} req.method
 * @param {string[]} req.path   path after /api, e.g. ['state']
 * @param {object} req.query
 * @param {object} req.body
 * @param {string} req.transport  'socket' | 'poll' — what the client should use
 */
export async function handleApi({ method, path, query = {}, body = {}, transport = 'poll' }) {
  const route = (path[0] || '').toLowerCase();

  switch (route) {
    case 'config':
      return ok({
        transport,
        storage: store().kind,
        serverless: isServerless(),
        // Surfaced so the client can show a real explanation instead of silently failing.
        problem: configProblem(),
      });

    case 'board':
      return ok(R.boardData());

    case 'health':
      return ok({ ok: !configProblem(), storage: store().kind, redis: hasRedis() });

    case 'rooms':
      return ok({ rooms: await R.listOpen() });

    case 'state': {
      if (method !== 'GET') return bad(405, 'Use GET.');
      const code = query.code;
      if (!code) return bad(400, 'Which game?');
      const res = await R.getState(code, query.since, query.playerId);
      if (res.error) return bad(404, res.error);
      return ok(res);
    }

    case 'session': {
      if (method !== 'POST') return bad(405, 'Use POST.');
      const kind = String(body.kind || '');
      if (kind === 'create') {
        const res = await R.createRoom({
          name: body.name, tokenId: body.tokenId, options: body.options,
        });
        return res.error ? bad(400, res.error) : ok(res);
      }
      if (kind === 'join') {
        const res = await R.joinRoom({
          code: body.code, name: body.name, tokenId: body.tokenId,
        });
        return res.error ? bad(400, res.error) : ok(res);
      }
      if (kind === 'rejoin') {
        const res = await R.rejoin({ code: body.code, playerId: body.playerId });
        return res.error ? bad(404, res.error) : ok(res);
      }
      return bad(400, 'Unknown session kind.');
    }

    case 'action': {
      if (method !== 'POST') return bad(405, 'Use POST.');
      const { code, playerId, type } = body;
      if (!code || !playerId || !type) return bad(400, 'Missing code, playerId or type.');
      if (!R.isAction(type)) return bad(400, `Unknown action "${type}".`);
      const res = await R.act(code, playerId, type, body.payload || {});
      // A rejected move is a normal part of play (wrong turn, not enough cash), so it comes
      // back as a 200 with an error the client can show as a toast.
      return ok(res.error ? { error: res.error } : { ok: true, version: res.version });
    }

    default:
      return bad(404, 'No such endpoint.');
  }
}
