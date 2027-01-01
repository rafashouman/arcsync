import assert from 'node:assert/strict';
import test from 'node:test';
import { firstIssue, postIssues } from '../src/libs/postIssues.ts';

const now = Date.parse('2027-01-01T12:00:00Z');
const tiktok = { title: '', creatorError: '', maxSeconds: 60, videoSeconds: 30, privacyLevel: 'SELF_ONLY', consent: true, commercial: false, brandOrganic: false, brandContent: false };
const schedule = { date: '2027-01-02', time: '12:00', timeZone: 'UTC' };
const to = (platform, format, extra = {}) => ({ platform, format, accountId: 'a'.repeat(24), ...extra });
const check = (input) => postIssues({ caption: 'Oi', mediaUrls: [], destinations: [], tiktok, schedule, now, ...input });
const fields = (issues) => issues.map((issue) => `${issue.platform ?? '-'}:${issue.field}${issue.missing ? '?' : ''}`);

test('a complete post has nothing to fix', () => {
  assert.deepEqual(check({ mediaUrls: ['a.mp4'], destinations: [to('instagram', 'reel'), to('facebook', 'video'), to('tiktok', 'video'), to('youtube', 'video')] }), []);
});
test('every network reports its own problem, on the field that fixes it', () => {
  const issues = check({ caption: 'x'.repeat(2300), mediaUrls: ['a.png'], destinations: [to('tiktok', 'video'), to('instagram', 'feed', { accountId: '' }), to('facebook', 'feed')] });
  assert.deepEqual(fields(issues), ['instagram:account?', 'instagram:media', 'instagram:caption', 'tiktok:media', 'tiktok:caption']);
});
test('a text or file made for one network is what counts there', () => {
  const issues = check({ caption: 'x'.repeat(2300), destinations: [to('instagram', 'feed', { caption: 'curta', mediaUrls: ['a.jpg'] })] });
  assert.deepEqual(issues, []);
});
test('an empty post only has missing fields, never mistakes', () => {
  assert.deepEqual(fields(check({ caption: '' })), ['-:networks?']);
  assert.ok(check({ caption: '', destinations: [to('instagram', 'feed'), to('youtube', 'video')] }).every((issue) => issue.missing));
});
test('wrong format is told apart from wrong media', () => {
  assert.deepEqual(fields(check({ mediaUrls: ['a.mp4'], destinations: [to('instagram', 'feed')] })), ['instagram:format']);
});
test('TikTok and YouTube options point to the control', () => {
  const issues = check({ mediaUrls: ['a.mp4'], tiktok: { ...tiktok, videoSeconds: 90, privacyLevel: '', consent: false, commercial: true }, destinations: [to('tiktok', 'video'), to('youtube', 'video', { youtube: { title: '', description: '', privacyStatus: 'private', madeForKids: false, containsSyntheticMedia: false } })] });
  assert.deepEqual(issues.map((issue) => issue.target ?? issue.field), ['media', 'tiktok-privacy', 'tiktok-commercial-content', 'tiktok-consent', 'youtube-title']);
});
test('dates are checked only when scheduling, network by network', () => {
  const past = { ...schedule, date: '2026-12-31' };
  const destinations = [to('facebook', 'feed', { scheduledFor: '2026-12-30T12:00:00Z' })];
  assert.deepEqual(fields(check({ destinations, schedule: past })), ['facebook:schedule', '-:schedule']);
  assert.deepEqual(check({ destinations, schedule: null }), []);
  assert.deepEqual(fields(check({ destinations: [to('facebook', 'feed')], schedule: { ...schedule, date: '' } })), ['-:schedule?']);
});
test('the first issue follows the order of the page', () => {
  assert.equal(firstIssue(check({ destinations: [to('instagram', 'feed', { accountId: '' }), to('tiktok', 'video')] })).field, 'account');
  assert.equal(firstIssue([]), undefined);
});
