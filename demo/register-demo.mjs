// 注册一个测试房间并保持心跳。
// 用法：node demo/register-demo.mjs
const base = process.env.ROOM_SERVER || 'http://127.0.0.1:8787';

const room = {
  name: 'ATM10SKY 空岛测试房',
  host: 'nusky',
  version: '1.21.1',
  modpack: 'ATM10SKY 2.5.0',
  address: '10.66.66.1:25565',
  port: 25565,
  players: 1,
  maxPlayers: 8,
  description: '房间目录 API 的测试房间',
  tags: ['ATM10SKY', 'NeoForge'],
  visibility: 'public',
};

async function request(path, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${response.status}: ${text}`);
  return data;
}

const created = await request('/api/rooms', {
  method: 'POST',
  body: JSON.stringify(room),
});

console.log('room id:', created.room.id);
console.log('hostToken:', created.hostToken);
console.log('保存 hostToken；不要提交到 Git。按 Ctrl+C 删除房间。');

const interval = setInterval(async () => {
  try {
    await request(`/api/rooms/${created.room.id}/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${created.hostToken}` },
    });
    console.log(new Date().toLocaleTimeString(), 'heartbeat ok');
  } catch (error) {
    console.error('heartbeat failed:', error.message);
  }
}, created.heartbeatIntervalMs);

async function cleanup() {
  clearInterval(interval);
  try {
    await request(`/api/rooms/${created.room.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${created.hostToken}` },
    });
    console.log('room deleted');
  } catch (error) {
    console.error('cleanup failed:', error.message);
  }
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
