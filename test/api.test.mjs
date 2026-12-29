import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

async function start(options = {}) {
  const server = createApp({ ttlMs: 500, maxRooms: 10, ...options });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise(resolve => server.close(resolve));
    },
  };
}

async function createRoom(base, overrides = {}) {
  const response = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: '测试房',
      host: 'tester',
      version: '1.21.1',
      modpack: 'ATM10SKY 2.5.0',
      address: '10.66.66.1:25565',
      port: 25565,
      players: 1,
      maxPlayers: 8,
      tags: ['ATM10SKY'],
      ...overrides,
    }),
  });
  return { response, data: await response.json() };
}

test('health', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/api/health`);
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.rooms, 0);
  } finally {
    await app.close();
  }
});

test('create, list, heartbeat, patch, delete', async () => {
  const app = await start();
  try {
    const { response, data } = await createRoom(app.base);
    assert.equal(response.status, 201);
    assert.equal(data.room.name, '测试房');
    assert.equal(data.room.host, 'tester');
    assert.equal(typeof data.hostToken, 'string');
    assert.equal(data.room.hostTokenHash, undefined);

    const listResponse = await fetch(`${app.base}/api/rooms`);
    const list = await listResponse.json();
    assert.equal(list.total, 1);
    assert.equal(list.items[0].name, '测试房');
    assert.equal(list.items[0].hostToken, undefined);

    const badHeartbeat = await fetch(`${app.base}/api/rooms/${data.room.id}/heartbeat`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong' },
    });
    assert.equal(badHeartbeat.status, 401);

    const heartbeat = await fetch(`${app.base}/api/rooms/${data.room.id}/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.hostToken}` },
    });
    assert.equal(heartbeat.status, 200);
    const heartbeatData = await heartbeat.json();
    assert.equal(heartbeatData.room.id, data.room.id);
    assert.ok(heartbeatData.expiresAt > data.room.expiresAt);

    const patch = await fetch(`${app.base}/api/rooms/${data.room.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.hostToken}`,
      },
      body: JSON.stringify({ name: '改名后的房间', players: 2 }),
    });
    assert.equal(patch.status, 200);
    assert.equal((await patch.json()).room.name, '改名后的房间');

    const remove = await fetch(`${app.base}/api/rooms/${data.room.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${data.hostToken}` },
    });
    assert.equal(remove.status, 204);

    const missing = await fetch(`${app.base}/api/rooms/${data.room.id}`);
    assert.equal(missing.status, 404);
  } finally {
    await app.close();
  }
});

test('filters and validation', async () => {
  const app = await start();
  try {
    const created = await createRoom(app.base, {
      name: 'Skyblock',
      version: '1.20.1',
      tags: ['Skyblock', 'NeoForge'],
    });
    assert.equal(created.response.status, 201);

    const filtered = await (await fetch(`${app.base}/api/rooms?tag=skyblock&version=1.20.1`)).json();
    assert.equal(filtered.total, 1);
    const none = await (await fetch(`${app.base}/api/rooms?tag=missing`)).json();
    assert.equal(none.total, 0);

    const missingName = await fetch(`${app.base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: 'tester', version: '1.21.1', address: '10.66.66.1:25565' }),
    });
    assert.equal(missingName.status, 400);

    const badJson = await fetch(`${app.base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad',
    });
    assert.equal(badJson.status, 400);
  } finally {
    await app.close();
  }
});

test('expired rooms disappear', async () => {
  const app = await start({ ttlMs: 60 });
  try {
    const created = await createRoom(app.base);
    assert.equal(created.response.status, 201);
    await new Promise(resolve => setTimeout(resolve, 100));
    const list = await (await fetch(`${app.base}/api/rooms`)).json();
    assert.equal(list.total, 0);
  } finally {
    await app.close();
  }
});

test('room limit', async () => {
  const app = await start({ maxRooms: 2 });
  try {
    assert.equal((await createRoom(app.base)).response.status, 201);
    assert.equal((await createRoom(app.base)).response.status, 201);
    const third = await createRoom(app.base);
    assert.equal(third.response.status, 429);
    assert.equal(third.data.error.code, 'ROOM_LIMIT');
  } finally {
    await app.close();
  }
});

test('room kind defaults to server and accepts pcl', async () => {
  const app = await start();
  try {
    const legacy = await createRoom(app.base, { name: 'legacy' });
    assert.equal(legacy.response.status, 201);
    assert.equal(legacy.data.room.kind, 'server');

    const pcl = await createRoom(app.base, { name: 'pcl-room', kind: 'pcl', joinCode: 'U/AAAA-AAAA-AAAA-AAAA' });
    assert.equal(pcl.response.status, 201);
    assert.equal(pcl.data.room.kind, 'pcl');

    const bad = await createRoom(app.base, { name: 'bad', kind: 'other' });
    assert.equal(bad.response.status, 400);
  } finally {
    await app.close();
  }
});
