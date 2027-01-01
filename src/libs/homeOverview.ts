import { calendarDays, dateKey, postsOnDay } from './calendarSummary';
import { getDateTimeInputValues, getZonedDateTimeParts, isValidTimeZone } from './timeZones';
import type { PostRecord } from '@/src/types/post';

// Same tolerance as the monitoring page before a post counts as late.
const LATE_MS = 2 * 60_000;

export type AttentionReason = 'uncertain' | 'failed' | 'late' | 'rejected';

function attentionReason(post: PostRecord, now: number): AttentionReason | null {
  if (post.publishMayHaveSucceeded) return 'uncertain';
  if (post.status === 'failed') return 'failed';
  if (post.status !== 'pending' || post.approvalStatus === 'pending') return null;
  if (post.approvalStatus === 'rejected') return 'rejected';
  return Date.parse(post.scheduledFor ?? '') < now - LATE_MS ? 'late' : null;
}

/** What the home page shows: today, what is stuck, the next seven days and the drafts. */
export function homeOverview(posts: PostRecord[], now: Date, timeZone: string) {
  const { year, month, day } = getZonedDateTimeParts(now, timeZone);
  const today = new Date(year, month - 1, day);
  const time = now.getTime();
  const ready = posts
    .filter((post) => post.status === 'pending' && !['pending', 'rejected'].includes(post.approvalStatus ?? '') && Date.parse(post.scheduledFor ?? '') >= time)
    .sort((a, b) => Date.parse(a.scheduledFor!) - Date.parse(b.scheduledFor!));
  const todayPosts = postsOnDay(posts, today, timeZone);
  const drafts = posts.filter((post) => post.status === 'draft');
  return {
    today,
    todayPosts,
    leavingToday: ready.filter((post) => todayPosts.includes(post)).length,
    next: ready.find((post) => !todayPosts.includes(post)) ?? null,
    attention: posts.flatMap((post) => {
      const reason = attentionReason(post, time);
      return reason ? [{ post, reason }] : [];
    }).sort((a, b) => (b.post.scheduledFor ?? '').localeCompare(a.post.scheduledFor ?? '')),
    awaitingApproval: posts.filter((post) => post.status === 'pending' && post.approvalStatus === 'pending').length,
    drafts: drafts.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')),
    week: calendarDays(today, 0, 7).slice(1).map((date) => {
      const key = dateKey(date);
      return {
        date,
        key,
        posts: postsOnDay(posts, date, timeZone),
        plannedDrafts: drafts.filter((post) => post.suggestedFor && getDateTimeInputValues(post.suggestedFor, isValidTimeZone(post.timeZone) ? post.timeZone : timeZone).date === key).length,
      };
    }),
  };
}
