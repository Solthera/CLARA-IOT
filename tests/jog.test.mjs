import test from 'node:test';
import assert from 'node:assert/strict';
import { validateJog, validateCommand, HOME_ANGLES } from '../server/domain.mjs';
import { createCommandBridge } from '../server/mqtt/commands.mjs';
import { validateEsp2Telemetry } from '../server/mqtt/esp2-telemetry.mjs';

const manual = { mode: 'manual', running: false };

test('validateJog: manual ok, non-manual/running 409, input invalid 400', () => {
  assert.equal(validateJog({ joint: 'base', dir: 1 }, manual), null);
  assert.equal(validateJog({ joint: 'base', dir: 1 }, { mode: 'auto', running: false }).status, 409);
  assert.equal(validateJog({ joint: 'base', dir: 1 }, { mode: 'manual', running: true }).status, 409);
  assert.equal(validateJog({ joint: 'x', dir: 1 }, manual).status, 400);
  assert.equal(validateJog({ joint: 'all', dir: 1 }, manual).status, 400);
  assert.equal(validateJog({ joint: 'all', dir: 0 }, manual), null);
});

test('validateCommand: home and claw limit', () => {
  assert.equal(validateCommand('home', {}, manual), null);
  assert.ok(validateCommand('home', {}, { mode: 'auto', running: false }));
  assert.ok(validateCommand('servo', { channel: 0, angle: 91 }, manual));
  assert.equal(validateCommand('servo', { channel: 0, angle: 90 }, manual), null);
  assert.equal(HOME_ANGLES.length, 6);
});

test('publishJog memakai QoS 0 ke clara/esp2/jog', () => {
  const calls = [];
  const b = createCommandBridge({
    pool: null, states: { device: {} },
    mqtt: { publish: (t, body, o) => { calls.push([t, body, o]); return true; } },
  });
  assert.equal(b.publishJog({ joint: 'base', dir: 1 }), true);
  assert.equal(calls[0][0], 'clara/esp2/jog');
  assert.equal(calls[0][1].j, 'base');
  assert.equal(calls[0][2].qos, 0);
});

test('validateEsp2Telemetry menolak non-objek', () => {
  assert.ok(validateEsp2Telemetry(null));
});
