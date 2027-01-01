import { getDateTimeInputValues, getZonedDateTimeParts, isValidTimeZone } from './timeZones';
import type { PostRecord } from '@/src/types/post';

export function postsOnDay(posts: PostRecord[], day: Date, fallbackTimeZone = 'America/Sao_Paulo') {
  return posts.filter(post => {
    if (!post.scheduledFor || post.status === 'draft') return false;
    const parts = getZonedDateTimeParts(post.scheduledFor, isValidTimeZone(post.timeZone) ? post.timeZone : fallbackTimeZone);
    return parts.year === day.getFullYear() && parts.month === day.getMonth() + 1 && parts.day === day.getDate();
  }).sort((a, b) => Date.parse(a.scheduledFor!) - Date.parse(b.scheduledFor!));
}
export function calendarDays(anchor: Date, before: number, after: number) {
  return Array.from({ length: before + after + 1 }, (_, index) => new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + index - before));
}
/** YYYY-MM-DD of a calendar date, in the zone the date was built in. */
export function dateKey(date: Date) {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
/** Monday to Sunday around the date. */
export function weekOf(date: Date) {
  const sinceMonday = (date.getDay() + 6) % 7;
  return calendarDays(date, sinceMonday, 6 - sinceMonday);
}
/** Whole weeks covering the month of the date, so the grid never has holes. */
export function monthGrid(date: Date) {
  const first = weekOf(new Date(date.getFullYear(), date.getMonth(), 1))[0];
  const last = weekOf(new Date(date.getFullYear(), date.getMonth() + 1, 0))[6];
  return calendarDays(first, 0, Math.round((last.getTime() - first.getTime()) / 86_400_000));
}
/** When the post goes out or, for a draft, when it is meant to. */
export function plannedFor(post: PostRecord) {
  return post.status === 'draft' ? post.suggestedFor ?? null : post.scheduledFor;
}
/** Posts by calendar day, each in its own time zone. Posts without a date are left out. */
export function groupByDay(posts: PostRecord[], fallbackTimeZone: string) {
  const days = new Map<string, PostRecord[]>();
  const dated = posts.flatMap((post) => { const at = plannedFor(post); return at ? [{ post, at }] : []; }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const { post, at } of dated) {
    const key = getDateTimeInputValues(at, isValidTimeZone(post.timeZone) ? post.timeZone : fallbackTimeZone).date;
    days.set(key, [...(days.get(key) ?? []), post]);
  }
  return days;
}
