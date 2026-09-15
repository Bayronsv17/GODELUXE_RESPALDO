import assert from 'node:assert/strict';
import test from 'node:test';
import { withinPickupRadius } from '../src/pickup-radius.js';
test('10 km inclusive radius, all directions and invalid coordinates', () => {
  const degrees = km => km / 6371 * 180 / Math.PI;
  for (const sign of [-1, 1]) {
    assert.equal(withinPickupRadius(0, 0, sign * degrees(9.999), 0), true);
    assert.equal(withinPickupRadius(0, 0, 0, sign * degrees(10)), true);
    assert.equal(withinPickupRadius(0, 0, sign * degrees(10.001), 0), false);
  }
  for (const value of [undefined, null, NaN, Infinity, 91, '0']) {
    assert.equal(withinPickupRadius(value, 0, 0, 0), false);
    assert.equal(withinPickupRadius(0, 0, value, 0), false);
  }
});
