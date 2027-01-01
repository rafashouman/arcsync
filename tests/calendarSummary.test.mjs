import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDays, dateKey, groupByDay, monthGrid, postsOnDay, weekOf } from '../src/libs/calendarSummary.ts';

test('seven-day summary crosses month and year boundaries using calendar dates', () => {
  const days = calendarDays(new Date(2027, 0, 1), 3, 3);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map(day => [day.getFullYear(), day.getMonth() + 1, day.getDate()]), [[2026,12,29],[2026,12,30],[2026,12,31],[2027,1,1],[2027,1,2],[2027,1,3],[2027,1,4]]);
});
test('summary respects publication timezone, excludes drafts, sorts without mutating', () => {
  const posts = [
    { _id: 'later', status: 'pending', scheduledFor: '2026-11-08T02:00:00Z', timeZone: 'America/Sao_Paulo' },
    { _id: 'earlier', status: 'published', scheduledFor: '2026-11-07T15:00:00Z', timeZone: 'America/Sao_Paulo' },
    { _id: 'draft', status: 'draft', scheduledFor: '2026-11-07T15:00:00Z', timeZone: 'America/Sao_Paulo' },
    { _id: 'next-day', status: 'pending', scheduledFor: '2026-11-08T02:00:00Z', timeZone: 'UTC' },
    { _id: 'unscheduled', status: 'pending', scheduledFor: null, timeZone: null },
  ];
  assert.deepEqual(postsOnDay(posts, new Date(2026, 10, 7)).map(post => post._id), ['earlier', 'later']);
  assert.equal(posts[0]._id, 'later');
});
test('invalid legacy timezone uses the supplied viewing timezone', () => {
  const posts = [{ _id: 'legacy', status: 'failed', scheduledFor: '2026-11-08T02:00:00Z', timeZone: 'invalid' }];
  assert.equal(postsOnDay(posts, new Date(2026, 10, 7), 'America/Sao_Paulo').length, 1);
  assert.equal(postsOnDay(posts, new Date(2026, 10, 8), 'UTC').length, 1);
});
test('weeks start on Monday and the month grid covers whole weeks', () => {
  assert.deepEqual(weekOf(new Date(2027, 0, 3)).map(dateKey), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  const grid = monthGrid(new Date(2027, 0, 15)).map(dateKey);
  assert.equal(grid.length, 35);
  assert.equal(grid[0], '2026-12-28');
  assert.equal(grid.at(-1), '2027-01-31');
  // Months around a daylight saving change keep whole weeks.
  for (let month = 0; month < 24; month += 1) assert.equal(monthGrid(new Date(2026, month, 1)).length % 7, 0);
});
test('grouping uses each time zone, places planned drafts and drops undated posts', () => {
  const days = groupByDay([
    { _id: 'late', status: 'pending', scheduledFor: '2027-01-02T02:00:00Z', timeZone: 'America/Sao_Paulo' },
    { _id: 'early', status: 'published', scheduledFor: '2027-01-01T12:00:00Z', timeZone: 'America/Sao_Paulo' },
    { _id: 'utc', status: 'pending', scheduledFor: '2027-01-02T02:00:00Z', timeZone: 'UTC' },
    { _id: 'planned', status: 'draft', scheduledFor: null, suggestedFor: '2027-01-01T20:00:00Z', timeZone: 'America/Sao_Paulo' },
    { _id: 'undated', status: 'draft', scheduledFor: null, timeZone: null },
  ], 'UTC');
  assert.deepEqual(days.get('2027-01-01').map(post => post._id), ['early', 'planned', 'late']);
  assert.deepEqual(days.get('2027-01-02').map(post => post._id), ['utc']);
  assert.equal(days.size, 2);
});
