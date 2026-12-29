import crypto from 'node:crypto';

const DEFAULT_TTL_MS = 120_000;
const DEFAULT_MAX_ROOMS = 500;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest();
}

export class StoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

export class RoomStore {
  constructor({ ttlMs = DEFAULT_TTL_MS, maxRooms = DEFAULT_MAX_ROOMS, now = Date.now } = {}) {
    this.ttlMs = ttlMs;
    this.maxRooms = maxRooms;
    this.now = now;
    this.rooms = new Map();
  }

  cleanup() {
    const now = this.now();
    for (const [id, room] of this.rooms) {
      if (room.expiresAt <= now) this.rooms.delete(id);
    }
  }

  count() {
    this.cleanup();
    return this.rooms.size;
  }

  create(data) {
    this.cleanup();
    if (this.rooms.size >= this.maxRooms) {
      throw new StoreError('ROOM_LIMIT', 'Too many active rooms');
    }

    const now = this.now();
    const id = crypto.randomUUID();
    const hostToken = crypto.randomBytes(24).toString('base64url');
    const room = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + this.ttlMs,
      hostTokenHash: sha256(hostToken),
    };
    this.rooms.set(id, room);
    return {
      room: this.publicRoom(room),
      hostToken,
      ttlMs: this.ttlMs,
      heartbeatIntervalMs: Math.min(30_000, Math.max(5_000, Math.floor(this.ttlMs / 3))),
    };
  }

  publicRoom(room) {
    const { hostTokenHash, ...publicFields } = room;
    return { ...publicFields };
  }

  list({ version, modpack, tag, q, limit = 50, offset = 0 } = {}) {
    this.cleanup();
    const query = q?.toLowerCase();
    let rooms = [...this.rooms.values()].filter(room => room.visibility === 'public');

    if (version) rooms = rooms.filter(room => room.version === version);
    if (modpack) {
      const value = modpack.toLowerCase();
      rooms = rooms.filter(room => (room.modpack || '').toLowerCase().includes(value));
    }
    if (tag) {
      const value = tag.toLowerCase();
      rooms = rooms.filter(room => (room.tags || []).some(item => item.toLowerCase() === value));
    }
    if (query) {
      rooms = rooms.filter(room => {
        const haystack = [
          room.name,
          room.host,
          room.modpack,
          room.description,
          ...(room.tags || []),
        ].join(' ').toLowerCase();
        return haystack.includes(query);
      });
    }

    rooms.sort((a, b) => b.updatedAt - a.updatedAt);
    const total = rooms.length;
    const items = rooms.slice(offset, offset + limit).map(room => this.publicRoom(room));
    return { items, total, limit, offset, ttlMs: this.ttlMs };
  }

  get(id) {
    this.cleanup();
    const room = this.rooms.get(id);
    return room ? this.publicRoom(room) : null;
  }

  auth(id, token) {
    this.cleanup();
    const room = this.rooms.get(id);
    if (!room) return { error: 'NOT_FOUND' };
    if (!token) return { error: 'UNAUTHORIZED' };

    const provided = sha256(token);
    if (provided.length !== room.hostTokenHash.length || !crypto.timingSafeEqual(provided, room.hostTokenHash)) {
      return { error: 'UNAUTHORIZED' };
    }
    return { room };
  }

  update(id, token, patch) {
    const result = this.auth(id, token);
    if (result.error) return result;

    Object.assign(result.room, patch);
    const now = this.now();
    result.room.updatedAt = now;
    result.room.expiresAt = now + this.ttlMs;
    return { room: this.publicRoom(result.room) };
  }

  heartbeat(id, token) {
    const result = this.auth(id, token);
    if (result.error) return result;

    const now = this.now();
    result.room.updatedAt = now;
    result.room.expiresAt = now + this.ttlMs;
    return {
      room: this.publicRoom(result.room),
      expiresAt: result.room.expiresAt,
      ttlMs: this.ttlMs,
    };
  }

  remove(id, token) {
    const result = this.auth(id, token);
    if (result.error) return result;
    this.rooms.delete(id);
    return { ok: true };
  }
}
