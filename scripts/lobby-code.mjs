import crypto from 'node:crypto';

// Port of PCL CE's LobbyCodeGenerator (PCL.Core/Link/Scaffolding/LobbyCodeGenerator.cs).
const CHARS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BASE = 34n;
const DATA_LENGTH = 16;
const MAX_VALUE = BASE ** BigInt(DATA_LENGTH);
const PREFIX = 'U/';
const NETWORK_NAME_PREFIX = 'scaffolding-mc-';

function encode(value) {
  let current = value;
  let digits = '';
  for (let i = 0; i < DATA_LENGTH; i += 1) {
    digits += CHARS[Number(current % BASE)];
    current /= BASE;
  }
  const payload = `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8, 12)}-${digits.slice(12, 16)}`;
  return PREFIX + payload;
}

export function parse(code) {
  if (typeof code !== 'string') return null;
  const upper = code.trim().toUpperCase();
  if (!upper.startsWith(PREFIX) || upper.length !== 21) return null;
  const payload = upper.slice(PREFIX.length);
  if (payload[4] !== '-' || payload[9] !== '-' || payload[14] !== '-') return null;
  const digits = payload.replaceAll('-', '');
  if (digits.length !== DATA_LENGTH) return null;

  let value = 0n;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const digit = CHARS.indexOf(digits[i]);
    if (digit < 0) return null;
    value = value * BASE + BigInt(digit);
  }
  if (value % 7n !== 0n) return null;

  return {
    code: upper,
    networkName: NETWORK_NAME_PREFIX + payload.slice(0, 9),
    networkSecret: payload.slice(10),
  };
}

export function generate() {
  let random = 0n;
  for (const byte of crypto.randomBytes(16)) {
    random = (random << 8n) | BigInt(byte);
  }
  const inRange = random % MAX_VALUE;
  const valid = inRange - (inRange % 7n);
  const code = encode(valid);
  return parse(code);
}

export function describe(joinCode) {
  const parsed = parse(joinCode);
  if (!parsed) {
    throw new Error('Invalid join code; expected a PCL lobby code like U/XXXX-XXXX-XXXX-XXXX');
  }
  return parsed;
}
