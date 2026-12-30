import assert from 'node:assert/strict';
import test from 'node:test';
import { nextFreeSlots, parsePostingQueue } from '../src/libs/postingQueue.ts';

const timeZone = 'America/Sao_Paulo';
// Wednesday, 30 December 2026, 09:00 in São Paulo.
const now = Date.parse('2026-12-30T12:00:00Z');
const queue = (...slots) => ({ timeZone, slots });

test('fills Monday, Wednesday and Friday at 18:00 in order', () => {
  assert.deepEqual(nextFreeSlots(queue({ time: '18:00', days: [1, 3, 5] }), { taken: [], now, count: 4 }), [
    '2026-12-30T21:00:00.000Z', '2027-01-01T21:00:00.000Z', '2027-01-04T21:00:00.000Z', '2027-01-06T21:00:00.000Z',
  ]);
});

test('skips slots that are taken, past or about to pass', () => {
  const daily = queue({ time: '09:05', days: [0, 1, 2, 3, 4, 5, 6] }, { time: '18:00', days: [3] });
  assert.deepEqual(nextFreeSlots(daily, { taken: ['2026-12-30T21:00:40.000Z'], now, count: 1 }), ['2026-12-31T12:05:00.000Z']);
});

test('uses the local day, not the UTC day', () => {
  const lateNight = Date.parse('2026-12-31T01:00:00Z'); // Still Wednesday, 22:00.
  assert.deepEqual(nextFreeSlots(queue({ time: '23:00', days: [3] }), { taken: [], now: lateNight, count: 1 }), ['2026-12-31T02:00:00.000Z']);
});

test('keeps the local time across a clock change and skips a time that does not exist', () => {
  const zone = 'America/New_York';
  const slots = nextFreeSlots({ timeZone: zone, slots: [{ time: '02:30', days: [0] }] }, { taken: [], now: Date.parse('2027-03-08T12:00:00Z'), count: 1 });
  assert.deepEqual(slots, ['2027-03-21T06:30:00.000Z']); // 14 March jumps from 02:00 to 03:00.
});

test('gives fewer slots than asked when the year ends', () => {
  assert.equal(nextFreeSlots(queue({ time: '10:00', days: [1] }), { taken: [], now, count: 200 }).length, 52);
  assert.deepEqual(nextFreeSlots(queue(), { taken: [], now, count: 3 }), []);
});

test('cleans a queue and refuses a broken one', () => {
  assert.deepEqual(parsePostingQueue(queue({ time: '18:00', days: [5, 1] }, { time: '09:00', days: [2] }, { time: '18:00', days: [1, 3] })), queue({ time: '09:00', days: [2] }, { time: '18:00', days: [1, 3, 5] }));
  for (const slot of [{ time: '25:00', days: [1] }, { time: '18:00', days: [] }, { time: '18:00', days: [7] }, null]) assert.equal(parsePostingQueue(queue(slot)), null);
  assert.equal(parsePostingQueue({ timeZone: 'Lua/Cratera', slots: [] }), null);
  assert.equal(parsePostingQueue(undefined), null);
});
