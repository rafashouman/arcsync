import assert from 'node:assert/strict';
import test from 'node:test';
import { homeOverview } from '../src/libs/homeOverview.ts';

const zone = 'America/Sao_Paulo';
const now = new Date('2027-01-01T01:00:00Z'); // 22:00 of Dec 31 in São Paulo
const post = (_id, extra) => ({ _id, status: 'pending', approvalStatus: 'not_required', timeZone: zone, scheduledFor: null, ...extra });
const ids = (list) => list.map((item) => item._id);

test('today follows the workspace time zone, not UTC', () => {
  const view = homeOverview([
    post('tonight', { scheduledFor: '2027-01-01T02:00:00Z' }),
    post('tomorrow', { scheduledFor: '2027-01-01T15:00:00Z' }),
  ], now, zone);
  assert.equal(view.today.getDate(), 31);
  assert.deepEqual(ids(view.todayPosts), ['tonight']);
  assert.equal(view.leavingToday, 1);
  assert.equal(view.next._id, 'tomorrow');
  assert.equal(view.week.length, 7);
  assert.equal(view.week[0].key, '2027-01-01');
  assert.deepEqual(ids(view.week[0].posts), ['tomorrow']);
});

test('posts waiting for approval are never announced as leaving', () => {
  const view = homeOverview([
    post('waiting', { approvalStatus: 'pending', scheduledFor: '2027-01-01T02:00:00Z' }),
    post('returned', { approvalStatus: 'rejected', scheduledFor: '2027-01-02T02:00:00Z' }),
  ], now, zone);
  assert.equal(view.leavingToday, 0);
  assert.equal(view.next, null);
  assert.equal(view.awaitingApproval, 1);
  assert.deepEqual(view.attention.map((item) => item.reason), ['rejected']);
});

test('attention separates failures, uncertain results and late posts', () => {
  const view = homeOverview([
    post('failed', { status: 'failed', scheduledFor: '2026-12-30T12:00:00Z' }),
    post('uncertain', { status: 'failed', publishMayHaveSucceeded: true, scheduledFor: '2026-12-29T12:00:00Z' }),
    post('late', { scheduledFor: '2027-01-01T00:57:00Z' }),
    post('just-due', { scheduledFor: '2027-01-01T00:59:00Z' }),
    post('fine', { status: 'published', scheduledFor: '2026-12-28T12:00:00Z' }),
  ], now, zone);
  assert.deepEqual(view.attention.map(({ post: item, reason }) => [item._id, reason]), [['late', 'late'], ['failed', 'failed'], ['uncertain', 'uncertain']]);
});

test('a draft with a suggested date counts as planned for that day', () => {
  const view = homeOverview([
    post('draft', { status: 'draft', suggestedFor: '2027-01-03T15:00:00Z' }),
    post('loose', { status: 'draft' }),
  ], now, zone);
  assert.deepEqual(view.week.map((day) => day.plannedDrafts), [0, 0, 1, 0, 0, 0, 0]);
  assert.equal(view.drafts.length, 2);
});
