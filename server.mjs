import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RoomStore, StoreError } from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 64 * 1024;
const ALLOWED_FIELDS = new Set([
  'name', 'host', 'version', 'modpack', 'address', 'port',
  'players', 'maxPlayers', 'description', 'tags', 'joinCode', 'visibility', 'kind',
]);

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } });
}

function sendNoContent(res, status = 204) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end();
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'BODY_TOO_LARGE', 'Request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function textField(input, key, { required = false, max = 64 } = {}) {
  const value = input[key];
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, 'INVALID_FIELD', `${key} is required`);
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_FIELD', `${key} must be a string`);
  }
  const trimmed = value.trim();
  if (required && trimmed.length === 0) {
    throw new HttpError(400, 'INVALID_FIELD', `${key} must not be empty`);
  }
  if (trimmed.length > max) {
    throw new HttpError(400, 'INVALID_FIELD', `${key} is too long`);
  }
  return trimmed;
}

function integerField(input, key, { min, max, fallback } = {}) {
  const value = input[key];
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, 'INVALID_FIELD', `${key} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function validateRoom(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(input)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw new HttpError(400, 'INVALID_FIELD', `Unknown field: ${key}`);
    }
  }

  const output = {};
  const has = key => Object.prototype.hasOwnProperty.call(input, key);

  if (!partial || has('name')) output.name = textField(input, 'name', { required: true, max: 64 });
  if (!partial || has('host')) output.host = textField(input, 'host', { required: true, max: 32 });
  if (!partial || has('version')) output.version = textField(input, 'version', { required: true, max: 32 });
  if (!partial || has('modpack')) output.modpack = textField(input, 'modpack', { max: 64 }) ?? '';
  if (!partial || has('address')) output.address = textField(input, 'address', { max: 128 }) ?? '';
  if (!partial || has('port')) output.port = integerField(input, 'port', { min: 1, max: 65535, fallback: null });
  if (!partial || has('players')) output.players = integerField(input, 'players', { min: 0, max: 10_000, fallback: 0 });
  if (!partial || has('maxPlayers')) output.maxPlayers = integerField(input, 'maxPlayers', { min: 1, max: 10_000, fallback: 8 });
  if (!partial || has('description')) output.description = textField(input, 'description', { max: 500 }) ?? '';
  if (!partial || has('joinCode')) output.joinCode = textField(input, 'joinCode', { max: 128 }) ?? '';
  if (!partial || has('visibility')) {
    const visibility = input.visibility ?? 'public';
    if (visibility !== 'public' && visibility !== 'unlisted') {
      throw new HttpError(400, 'INVALID_FIELD', 'visibility must be public or unlisted');
    }
    output.visibility = visibility;
  }
  if (!partial || has('kind')) {
    const kind = input.kind ?? 'server';
    if (kind !== 'server' && kind !== 'pcl') {
      throw new HttpError(400, 'INVALID_FIELD', 'kind must be server or pcl');
    }
    output.kind = kind;
  }
  if (!partial || has('tags')) {
    const tags = input.tags ?? [];
    if (!Array.isArray(tags) || tags.length > 8) {
      throw new HttpError(400, 'INVALID_FIELD', 'tags must be an array of at most 8 strings');
    }
    output.tags = tags.map(tag => {
      if (typeof tag !== 'string' || tag.trim().length === 0 || tag.trim().length > 24) {
        throw new HttpError(400, 'INVALID_FIELD', 'each tag must be 1-24 characters');
      }
      return tag.trim();
    });
  }

  if (!partial && !output.address && !output.joinCode) {
    throw new HttpError(400, 'INVALID_FIELD', 'address or joinCode is required');
  }
  if (output.players !== undefined && output.maxPlayers !== undefined && output.players > output.maxPlayers) {
    throw new HttpError(400, 'INVALID_FIELD', 'players must not exceed maxPlayers');
  }
  return output;
}

function bearerToken(req) {
  const value = req.headers.authorization || '';
  return value.startsWith('Bearer ') ? value.slice(7).trim() : '';
}

function queryInteger(value, fallback, min, max) {
  if (value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new HttpError(400, 'INVALID_QUERY', `Query value must be between ${min} and ${max}`);
  }
  return number;
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

async function serveStatic(res, publicDir, pathname) {
  const file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (file.includes('..') || path.isAbsolute(file)) {
    sendError(res, 404, 'NOT_FOUND', 'Not found');
    return;
  }
  const fullPath = path.join(publicDir, file);
  try {
    const body = await readFile(fullPath);
    const ext = path.extname(fullPath);
    res.writeHead(200, {
      'Content-Type': contentTypes[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    sendError(res, 404, 'NOT_FOUND', 'Not found');
  }
}

export function createApp({
  ttlMs = 120_000,
  maxRooms = 500,
  publicDir = DEFAULT_PUBLIC_DIR,
  now = Date.now,
} = {}) {
  const store = new RoomStore({ ttlMs, maxRooms, now });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(url.pathname);

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        });
        res.end();
        return;
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, rooms: store.count(), now: new Date(now()).toISOString(), ttlMs });
        return;
      }

      if (pathname === '/api/rooms' && req.method === 'GET') {
        const result = store.list({
          version: url.searchParams.get('version') || undefined,
          modpack: url.searchParams.get('modpack') || undefined,
          tag: url.searchParams.get('tag') || undefined,
          q: url.searchParams.get('q') || undefined,
          limit: queryInteger(url.searchParams.get('limit'), 50, 1, 100),
          offset: queryInteger(url.searchParams.get('offset'), 0, 0, 100_000),
        });
        sendJson(res, 200, { ...result, now: new Date(now()).toISOString() });
        return;
      }

      if (pathname === '/api/rooms' && req.method === 'POST') {
        const input = validateRoom(await readJson(req));
        try {
          const result = store.create(input);
          sendJson(res, 201, result);
        } catch (error) {
          if (error instanceof StoreError && error.code === 'ROOM_LIMIT') {
            sendError(res, 429, 'ROOM_LIMIT', 'Too many active rooms');
            return;
          }
          throw error;
        }
        return;
      }

      const roomMatch = pathname.match(/^\/api\/rooms\/([^/]+)(?:\/(heartbeat))?$/);
      if (roomMatch) {
        const roomId = roomMatch[1];
        const isHeartbeat = Boolean(roomMatch[2]);

        if (isHeartbeat && req.method === 'POST') {
          const result = store.heartbeat(roomId, bearerToken(req));
          if (result.error === 'NOT_FOUND') {
            sendError(res, 404, 'ROOM_NOT_FOUND', 'Room not found or expired');
            return;
          }
          if (result.error === 'UNAUTHORIZED') {
            sendError(res, 401, 'UNAUTHORIZED', 'Missing or invalid host token');
            return;
          }
          sendJson(res, 200, result);
          return;
        }

        if (!isHeartbeat && req.method === 'GET') {
          const room = store.get(roomId);
          if (!room) {
            sendError(res, 404, 'ROOM_NOT_FOUND', 'Room not found or expired');
            return;
          }
          sendJson(res, 200, { room });
          return;
        }

        if (!isHeartbeat && req.method === 'PATCH') {
          const result = store.update(roomId, bearerToken(req), validateRoom(await readJson(req), { partial: true }));
          if (result.error === 'NOT_FOUND') {
            sendError(res, 404, 'ROOM_NOT_FOUND', 'Room not found or expired');
            return;
          }
          if (result.error === 'UNAUTHORIZED') {
            sendError(res, 401, 'UNAUTHORIZED', 'Missing or invalid host token');
            return;
          }
          sendJson(res, 200, result);
          return;
        }

        if (!isHeartbeat && req.method === 'DELETE') {
          const result = store.remove(roomId, bearerToken(req));
          if (result.error === 'NOT_FOUND') {
            sendError(res, 404, 'ROOM_NOT_FOUND', 'Room not found or expired');
            return;
          }
          if (result.error === 'UNAUTHORIZED') {
            sendError(res, 401, 'UNAUTHORIZED', 'Missing or invalid host token');
            return;
          }
          sendNoContent(res);
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendError(res, 404, 'API_NOT_FOUND', 'API route not found');
        return;
      }

      await serveStatic(res, publicDir, pathname);
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error.status, error.code, error.message);
        return;
      }
      console.error(error);
      sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
    }
  });

  return server;
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '0.0.0.0';
  const ttlMs = Number(process.env.ROOM_TTL_SECONDS || 120) * 1000;
  const maxRooms = Number(process.env.MAX_ROOMS || 500);
  const server = createApp({ ttlMs, maxRooms });
  server.listen(port, host, () => {
    console.log(`mc-room-list listening on http://${host}:${port}`);
    console.log(`room TTL: ${ttlMs / 1000}s, max rooms: ${maxRooms}`);
  });
}
