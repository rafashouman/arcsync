import { getDateTimeInputValues, isValidTimeZone, zonedDateTimeToIso } from '@/src/libs/timeZones';

/** One time of day on some days of the week, where 0 is Sunday. */
export interface PostingSlot { time: string; days: number[] }
export interface PostingQueue { timeZone: string; slots: PostingSlot[] }

export const MAX_POSTING_SLOTS = 20;
export const MAX_QUEUE_REQUEST = 200;
const MINUTE = 60_000;
// A slot about to go by leaves no time to review and save the post.
const LEAD_MS = 10 * MINUTE;
const SEARCH_DAYS = 366;

export function parsePostingQueue(input: unknown): PostingQueue | null {
  if (typeof input !== 'object' || input === null) return null;
  const { timeZone, slots } = input as Partial<PostingQueue>;
  if (!isValidTimeZone(timeZone) || !Array.isArray(slots) || slots.length > MAX_POSTING_SLOTS) return null;
  const byTime = new Map<string, Set<number>>();
  for (const slot of slots) {
    if (typeof slot?.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time)) return null;
    if (!Array.isArray(slot.days) || !slot.days.length || !slot.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) return null;
    byTime.set(slot.time, new Set([...(byTime.get(slot.time) ?? []), ...slot.days]));
  }
  return {
    timeZone,
    slots: [...byTime].map(([time, days]) => ({ time, days: [...days].sort() })).sort((a, b) => a.time.localeCompare(b.time)),
  };
}

/** The next free slots, in order. Two posts never share the same minute. */
export function nextFreeSlots(queue: PostingQueue, options: { taken: Iterable<string>; now: number; count: number }): string[] {
  const minuteOf = (iso: string) => Math.floor(Date.parse(iso) / MINUTE);
  const taken = new Set([...options.taken].map(minuteOf));
  const [year, month, day] = getDateTimeInputValues(new Date(options.now), queue.timeZone).date.split('-').map(Number);
  const free: string[] = [];
  for (let offset = 0; offset < SEARCH_DAYS && free.length < options.count; offset++) {
    const date = new Date(Date.UTC(year, month - 1, day + offset));
    for (const slot of queue.slots) {
      if (free.length >= options.count) break;
      if (!slot.days.includes(date.getUTCDay())) continue;
      // Null when the clock skips this time in a daylight saving change.
      const iso = zonedDateTimeToIso(date.toISOString().slice(0, 10), slot.time, queue.timeZone);
      if (!iso || Date.parse(iso) < options.now + LEAD_MS || taken.has(minuteOf(iso))) continue;
      taken.add(minuteOf(iso));
      free.push(iso);
    }
  }
  return free;
}
