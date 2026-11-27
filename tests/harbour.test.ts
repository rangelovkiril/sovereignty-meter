import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { OperatorRow } from '../utils/aggregate.ts';
import { harbourLayout, paintFor } from '../utils/harbour.ts';

function row(asn: number, partial: Partial<OperatorRow>): OperatorRow {
  return {
    asn,
    otherAsns: [],
    holder: `Holder ${asn}`,
    operatorClass: 'cdn',
    jurisdictionCountry: 'US',
    jurisdiction: 'out',
    locationCountry: 'BG',
    location: 'in',
    requests: 10,
    ...partial,
  };
}

test('up to five ships moored, from operators served from inside', () => {
  const operators = [1, 2, 3, 4, 5, 6, 7].map((asn) => row(asn, {}));
  const { ships } = harbourLayout(operators);
  assert.equal(ships.length, 5);
  assert.ok(ships.every((ship) => ship.scale === 2.4));
  assert.deepEqual(ships.map((ship) => ship.asn).sort(), [1, 2, 3, 4, 5]);
});

test('the largest operator served from outside rides on the horizon', () => {
  const { ships } = harbourLayout([
    row(1, { location: 'out', locationCountry: 'US' }),
    row(2, { location: 'out', locationCountry: 'US' }),
    row(3, {}),
  ]);
  const horizon = ships.filter((ship) => ship.scale === 0.9);
  assert.deepEqual(horizon.map((ship) => ship.asn), [1]);
  assert.equal(ships.length, 2);
});

test('unknown location is never drawn', () => {
  assert.equal(harbourLayout([row(1, { location: 'unknown', locationCountry: null })]).ships.length, 0);
});

test('ship type follows the operator class', () => {
  const { ships } = harbourLayout([
    row(1, { operatorClass: 'hyperscaler' }),
    row(2, { operatorClass: 'cdn' }),
    row(3, { operatorClass: 'hosting' }),
    row(4, { operatorClass: 'local-isp' }),
    row(5, { operatorClass: 'other' }),
  ]);
  const kinds = Object.fromEntries(ships.map((ship) => [ship.asn, ship.kind]));
  assert.deepEqual(kinds, { 1: 'lng', 2: 'feeder', 3: 'coaster', 4: 'tug', 5: 'coaster' });
});

test('drawn back to front, with the mock-up waterlines', () => {
  const operators = [1, 2, 3, 4, 5].map((asn) => row(asn, {}));
  const { ships } = harbourLayout(operators);
  const ys = ships.map((ship) => ship.y);
  assert.deepEqual(ys, [...ys].sort((a, b) => a - b));
  // Largest first, left to right, as in the mock-up: translate(-13.6 71.5).
  const first = ships.find((ship) => ship.asn === 1);
  assert.equal(first?.y, 71.5);
  assert.ok(Math.abs((first?.x ?? 0) + 13.6) < 0.01);
});

test('flags: jurisdiction always, location only when it differs', () => {
  const { ships } = harbourLayout([
    row(13335, { jurisdictionCountry: 'US', locationCountry: 'BG' }),
    row(24940, { jurisdictionCountry: 'DE', locationCountry: 'DE', jurisdiction: 'in' }),
    row(64500, { jurisdictionCountry: null, locationCountry: 'BG', jurisdiction: 'unknown' }),
  ]);
  const flags = Object.fromEntries(ships.map((ship) => [ship.asn, ship.flags.map((flag) => flag.country)]));
  assert.deepEqual(flags, { 13335: ['US', 'BG'], 24940: ['DE'], 64500: [] });
});

test('the same operator always gets the same paint; other is neutral', () => {
  assert.deepEqual(paintFor(13335, 'cdn'), paintFor(13335, 'cdn'));
  assert.notDeepEqual(paintFor(13335, 'cdn'), paintFor(13336, 'cdn'));
  assert.deepEqual(paintFor(13335, 'other'), ['#9AA3A0', '#5E6E6A']);
});

test('each ship sinks into a strip of water down to the bottom edge', () => {
  const [ship] = harbourLayout([row(1, { operatorClass: 'cdn' })]).ships;
  assert.ok(ship);
  // Mock-up: feeder at translate(-13.6 71.5) → strip x 5, width 49.2.
  assert.ok(Math.abs(ship.water.x - 5) < 0.01);
  assert.ok(Math.abs(ship.water.width - 49.2) < 0.01);
  assert.ok(Math.abs(ship.water.y + ship.water.height - 136) < 0.01);
});
