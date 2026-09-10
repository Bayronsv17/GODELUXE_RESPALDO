import assert from 'node:assert/strict';
import test from 'node:test';
import { assertTransitionAllowed, isTerminalStatus } from '../src/state-machine.js';

const allowed = [
  ['PENDING', 'ACCEPTED'], ['ACCEPTED', 'ARRIVED'], ['ACCEPTED', 'CANCELLED'],
  ['ARRIVED', 'IN_PROGRESS'], ['ARRIVED', 'CANCELLED'],
  ['IN_PROGRESS', 'COMPLETED'], ['IN_PROGRESS', 'CANCELLED'],
];
for (const [from, to] of allowed) test(`allows ${from} -> ${to}`, () => assert.doesNotThrow(() => assertTransitionAllowed(from, to)));

for (const [from, to] of [
  ['PENDING', 'COMPLETED'], ['ACCEPTED', 'COMPLETED'], ['ARRIVED', 'COMPLETED'],
  ['COMPLETED', 'IN_PROGRESS'], ['CANCELLED', 'ACCEPTED'], ['IN_PROGRESS', 'ARRIVED'],
]) {
  test(`rejects ${from} -> ${to}`, () => assert.throws(() => assertTransitionAllowed(from, to), error => error.code === 'INVALID_TRIP_TRANSITION'));
}

test('terminal states are explicit', () => {
  assert.equal(isTerminalStatus('COMPLETED'), true);
  assert.equal(isTerminalStatus('CANCELLED'), true);
  assert.equal(isTerminalStatus('IN_PROGRESS'), false);
});
