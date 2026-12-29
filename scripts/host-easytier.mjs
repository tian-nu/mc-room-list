import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { describe as describeJoinCode, generate as generateJoinCode } from './lobby-code.mjs';

const { values: options } = parseArgs({
  options: {
    name: { type: 'string', default: 'Minecraft 服务器' },
    host: { type: 'string', default: os.hostname() },
    version: { type: 'string', default: 'unknown' },
    modpack: { type: 'string', default: '' },
    port: { type: 'string', default: '25565' },
    players: { type: 'string', default: '1' },
    'max-players': { type: 'string', default: '8' },
    description: { type: 'string', default: '' },
    tags: { type: 'string', default: '' },
    visibility: { type: 'string', default: 'public' },
    api: { type: 'string', default: 'http://127.0.0.1:8787' },
    relay: { type: 'string', default: '' },
    easytier: { type: 'string', default: process.env.EASYTIER_CORE || 'easytier-core' },
    'join-code': { type: 'string', default: '' },
    'machine-id': { type: 'string', default: '' },
    hostname: { type: 'string', default: '' },
    help: { type: 'boolean', default: false },
  },
  strict: true,
});

if (options.help) {
  console.log(`Usage: node scripts/host-easytier.mjs --name <room> --port <mc-port> --version <mc-version> [options]

Options:
  --api <url>            Room directory URL (default http://127.0.0.1:8787)
  --relay <urls>         EasyTier peer URLs, comma/semicolon separated
  --easytier <path>      easytier-core executable (default $EASYTIER_CORE or easytier-core)
  --host <name>          Host name shown in the room list
  --version <version>    Minecraft version (required by the room directory)
  --modpack <name>       Modpack name
  --players <n>          Initial player count (default 1)
  --max-players <n>      Max players (default 8)
  --description <text>   Room description
  --tags <a,b>           Tags separated by comma
  --visibility <value>   public or unlisted
  --join-code <code>     Reuse an existing PCL lobby code (default: generate)
  --machine-id <id>      EasyTier machine id (default: random)
  --hostname <name>      EasyTier hostname`);
  process.exit(0);
}

const port = Number.parseInt(options.port, 10);
const players = Number.parseInt(options.players, 10);
const maxPlayers = Number.parseInt(options['max-players'], 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('--port must be an integer between 1 and 65535');
}
if (!Number.isInteger(players) || players < 0) {
  throw new Error('--players must be a non-negative integer');
}
if (!Number.isInteger(maxPlayers) || maxPlayers < 1) {
  throw new Error('--max-players must be a positive integer');
}
if (options.visibility !== 'public' && options.visibility !== 'unlisted') {
  throw new Error('--visibility must be public or unlisted');
}

const api = options.api.replace(/\/+$/, '');
const joinCode = options['join-code'] ? describeJoinCode(options['join-code']) : generateJoinCode();
const tags = options.tags
  .split(/[,，;、]/)
  .map(tag => tag.trim())
  .filter(Boolean)
  .slice(0, 8)
  .map(tag => tag.slice(0, 24));
const defaultRelays = ['tcp://public.easytier.top:11010', 'tcp://public2.easytier.cn:54321'];
const relays = (options.relay ? options.relay.split(/[;,\s]+/).filter(Boolean) : defaultRelays);
const machineId = options['machine-id'] || `pcl-room-host-${crypto.randomUUID()}`;
const hostname = options.hostname || `pcl-room-host-${port}`;

let child = null;
let roomId = '';
let hostToken = '';
let heartbeatIntervalMs = 30000;
let stopping = false;

function log(message) {
  console.log(`[room-host ${new Date().toISOString()}] ${message}`);
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getFreeTcpPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const freePort = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(freePort));
    });
  });
}

async function request(url, init, timeoutMs = 10000) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  return response;
}

async function registerRoom() {
  const body = {
    name: options.name,
    host: options.host,
    version: options.version,
    modpack: options.modpack,
    address: `10.114.51.41:${port}`,
    port,
    players,
    maxPlayers,
    description: options.description,
    tags,
    joinCode: joinCode.code,
    visibility: options.visibility,
    kind: 'server',
  };
  const response = await request(`${api}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`register failed: HTTP ${response.status} ${text}`);
  }
  const data = JSON.parse(text);
  roomId = data.room?.id || '';
  hostToken = data.hostToken || '';
  heartbeatIntervalMs = Math.min(60000, Math.max(5000, Number(data.heartbeatIntervalMs) || 30000));
  if (!roomId || !hostToken) {
    throw new Error('room directory returned an incomplete registration');
  }
  log(`room registered: id=${roomId} code=${joinCode.code} address=10.114.51.41:${port}`);
}

async function heartbeatLoop() {
  while (!stopping) {
    await delay(heartbeatIntervalMs);
    if (stopping) break;
    try {
      const response = await request(`${api}/api/rooms/${encodeURIComponent(roomId)}/heartbeat`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (response.status === 404) {
        log('room expired in directory; registering again');
        await registerRoom();
      } else if (!response.ok) {
        log(`heartbeat failed: HTTP ${response.status}`);
      }
    } catch (error) {
      log(`heartbeat failed: ${error.message}`);
    }
  }
}

async function cleanup(reason, exitCode = 0) {
  if (stopping) return;
  stopping = true;
  log(`stopping: ${reason}`);
  if (roomId && hostToken) {
    try {
      await request(`${api}/api/rooms/${encodeURIComponent(roomId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${hostToken}` },
      }, 5000);
    } catch (error) {
      log(`delete room failed: ${error.message}`);
    }
  }
  if (child && child.exitCode === null) {
    child.kill();
    await delay(1000);
    if (child.exitCode === null) {
      child.kill('SIGKILL');
    }
  }
  process.exit(exitCode);
}

process.on('SIGINT', () => cleanup('SIGINT'));
process.on('SIGTERM', () => cleanup('SIGTERM'));

try {
  const rpcPort = await getFreeTcpPort();
  const args = [
    '--no-tun',
    '--multi-thread',
    '--enable-kcp-proxy',
    '--enable-quic-proxy',
    '--encryption-algorithm', 'aes-gcm',
    '--compression', 'zstd',
    '--network-name', joinCode.networkName,
    '--network-secret', joinCode.networkSecret,
    '--private-mode', 'true',
    '--relay-network-whitelist', joinCode.networkName,
    '--machine-id', machineId,
    '--rpc-portal', `127.0.0.1:${rpcPort}`,
    '--hostname', hostname,
    '-i', '10.114.51.41',
    '--tcp-whitelist', String(port),
    '--udp-whitelist', String(port),
    '-l', 'tcp://0.0.0.0:0',
    '-l', 'udp://0.0.0.0:0',
  ];
  for (const relay of relays) {
    args.push('-p', relay);
  }

  log(`starting EasyTier: ${options.easytier} ${args.join(' ')}`);
  child = spawn(options.easytier, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', chunk => log(`[easytier] ${chunk.toString().trimEnd()}`));
  child.stderr.on('data', chunk => log(`[easytier] ${chunk.toString().trimEnd()}`));
  child.on('error', error => {
    log(`failed to start EasyTier: ${error.message}`);
    cleanup('EasyTier launch error', 1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      log(`EasyTier exited unexpectedly (code=${code}, signal=${signal})`);
      cleanup('EasyTier exited', 1);
    }
  });

  await delay(800);
  if (stopping) {
    process.exit(1);
  }
  await registerRoom();
  log(`room is online. join code: ${joinCode.code}`);
  log(`relays: ${relays.join(', ')}`);
  await heartbeatLoop();
} catch (error) {
  log(`fatal: ${error.message}`);
  await cleanup('fatal error', 1);
}
