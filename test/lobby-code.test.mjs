import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, parse } from '../scripts/lobby-code.mjs';

test('lobby code round-trips through the PCL CE format', () => {
  for (let i = 0; i < 200; i += 1) {
    const generated = generate();
    assert.match(generated.code, /^U\/[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}$/);
    const parsed = parse(generated.code);
    assert.deepEqual(parsed, generated);
    assert.ok(parsed.networkName.startsWith('scaffolding-mc-'));
    assert.equal(parsed.networkSecret.length, 9);
  }
});

test('invalid lobby codes are rejected', () => {
  assert.equal(parse(''), null);
  assert.equal(parse('hello'), null);
  assert.equal(parse('U/AAAA-AAAA-AAAA'), null);
  assert.equal(parse('U/AAAA-AAAA-AAAA-AAAAA'), null);
  assert.equal(parse('U/IIII-IIII-IIII-IIII'), null);
});
