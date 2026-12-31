import { getDateTimeInputValues } from './timeZones';

export type CompetitorPlatform = 'instagram' | 'youtube';

export interface InstagramPost {
  id: string;
  at: string;
  format: 'Foto' | 'Carrossel' | 'Reel' | 'Vídeo';
  /** Null when the owner hides the count. */
  likes: number | null;
  comments: number | null;
  views: number | null;
  caption: string;
  link: string;
}
export interface InstagramProfile {
  username: string;
  name: string;
  followers: number;
  totalPosts: number;
  posts: InstagramPost[];
  /** False when the period has more posts than we read. */
  complete: boolean;
}

export interface YouTubeVideo { id: string; title: string; at: string; views: number | null; likes: number | null; comments: number | null }
export interface YouTubeChannel {
  id: string;
  title: string;
  /** Null when the channel hides it. */
  subscribers: number | null;
  totalVideos: number;
  totalViews: number;
  videos: YouTubeVideo[];
}

export const PERIOD_DAYS = 28;
const DAY = 86_400_000;
const WEEKDAYS = ['no domingo', 'na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado'];
const TIME_BANDS = [{ label: 'de madrugada (0h às 6h)', until: 6 }, { label: 'de manhã (6h às 12h)', until: 12 }, { label: 'à tarde (12h às 18h)', until: 18 }, { label: 'à noite (18h à 0h)', until: 24 }];

const INSTAGRAM_PAGES = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv']);

/** Accepts @name, name or a profile link. */
export function parseInstagramUsername(text: string): string | null {
  const value = text.trim().replace(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\//i, '').split(/[/?#]/)[0].replace(/^@/, '').toLowerCase();
  return /^[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/.test(value) && !INSTAGRAM_PAGES.has(value) ? value : null;
}

/** Accepts @name or a channel link. Anything else is something to search for. */
export function parseYouTubeChannel(text: string): { handle: string } | { id: string } | null {
  const value = text.trim().replace(/^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\//i, '');
  const id = /^(?:channel\/)?(UC[\w-]{22})(?:[/?#]|$)/.exec(value)?.[1];
  if (id) return { id };
  const handle = /^@([\p{L}\p{N}._·-]{3,30})(?:[/?#]|$)/u.exec(value)?.[1];
  return handle ? { handle } : null;
}

function average(values: (number | null)[]): number | null {
  const known = values.filter((value) => value !== null);
  return known.length ? known.reduce((total, value) => total + value, 0) / known.length : null;
}

const interactions = ({ likes, comments }: InstagramPost) => likes === null ? null : likes + (comments ?? 0);

/** Null on a tie: no option stands out. */
function mostCommon<T>(values: T[]): T | null {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return first && first[1] !== second?.[1] ? first[0] : null;
}

/** Today and the 27 days before it, as seen in the workspace's time zone. */
export function analyzeInstagram(profile: InstagramProfile, timeZone: string, now = Date.now()) {
  const [year, month, day] = getDateTimeInputValues(new Date(now), timeZone).date.split('-').map(Number);
  const days = Array.from({ length: PERIOD_DAYS }, (_, index) => ({ date: new Date(Date.UTC(year, month - 1, day) - (PERIOD_DAYS - 1 - index) * DAY).toISOString().slice(0, 10), count: 0 }));
  const byDate = new Map(days.map((entry) => [entry.date, entry]));
  const recent = profile.posts.flatMap((post) => {
    const local = getDateTimeInputValues(post.at, timeZone);
    const entry = byDate.get(local.date);
    if (!entry) return [];
    entry.count++;
    return [{ post, weekday: new Date(`${local.date}T00:00:00Z`).getUTCDay(), hour: Number(local.time.slice(0, 2)) }];
  });
  const posts = recent.map(({ post }) => post);
  const averageInteractions = average(posts.map(interactions));
  const weekday = mostCommon(recent.map((entry) => entry.weekday));
  const band = mostCommon(recent.map(({ hour }) => TIME_BANDS.findIndex(({ until }) => hour < until)));
  return {
    days,
    last7: days.slice(-7).reduce((total, { count }) => total + count, 0),
    last28: posts.length,
    perWeek: posts.length / (PERIOD_DAYS / 7),
    averageLikes: average(posts.map(({ likes }) => likes)),
    averageComments: average(posts.map(({ comments }) => comments)),
    averageViews: average(posts.map(({ views }) => views)),
    averageInteractions,
    engagementRate: averageInteractions !== null && profile.followers > 0 ? averageInteractions / profile.followers * 100 : null,
    formats: [...new Set(posts.map(({ format }) => format))].map((format) => {
      const same = posts.filter((post) => post.format === format);
      return { format, count: same.length, averageInteractions: average(same.map(interactions)) };
    }).sort((a, b) => b.count - a.count),
    // Two posts are not a habit.
    usualWeekday: posts.length >= 4 && weekday !== null ? WEEKDAYS[weekday] : null,
    usualTime: posts.length >= 4 && band !== null ? TIME_BANDS[band].label : null,
    topPosts: posts.filter((post) => interactions(post) !== null).sort((a, b) => interactions(b)! - interactions(a)!).slice(0, 3),
    lastPostAt: profile.posts.map(({ at }) => at).sort().at(-1) ?? null,
  };
}
export type InstagramAnalysis = ReturnType<typeof analyzeInstagram>;

export interface AnalyzedProfile { profile: InstagramProfile; analysis: InstagramAnalysis }
const decimal = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** Plain sentences, only when the numbers support them. */
export function competitorInsights(own: AnalyzedProfile | null, others: AnalyzedProfile[]): string[] {
  const insights: string[] = [];
  const active = others.filter(({ analysis }) => analysis.last28 > 0);
  if (!active.length) return insights;

  const pace = average(active.map(({ analysis }) => analysis.perWeek))!;
  if (own) {
    const mine = own.analysis.perWeek;
    const comparison = mine >= pace * 1.25 ? 'mais que' : mine <= pace * 0.8 ? 'menos que' : 'no mesmo ritmo de';
    insights.push(`Você publica ${decimal(mine)} por semana, ${comparison} seus concorrentes (${decimal(pace)} em média).`);
  } else insights.push(`Seus concorrentes publicam ${decimal(pace)} por semana, em média.`);

  const formats = new Map<string, number[]>();
  for (const post of active.flatMap(({ analysis, profile }) => profile.posts.filter(({ at }) => Date.parse(at) >= Date.parse(analysis.days[0].date) && profile.followers > 0).map((item) => ({ format: item.format, rate: interactions(item) === null ? null : interactions(item)! / profile.followers })))) {
    if (post.rate !== null) formats.set(post.format, [...formats.get(post.format) ?? [], post.rate]);
  }
  // Rates, not totals, so one big account does not decide for everyone.
  const ranked = [...formats].filter(([, rates]) => rates.length >= 3).map(([format, rates]) => ({ format, rate: average(rates)! })).sort((a, b) => b.rate - a.rate);
  if (ranked.length >= 2 && ranked[0].rate >= ranked[1].rate * 1.2) insights.push(`${ranked[0].format} é o formato com mais resposta entre eles: ${decimal(ranked[0].rate / ranked[1].rate)} vezes o segundo colocado, ${ranked[1].format}.`);

  const best = active.filter(({ analysis }) => analysis.engagementRate !== null && analysis.last28 >= 3).sort((a, b) => b.analysis.engagementRate! - a.analysis.engagementRate!)[0];
  if (best && active.length >= 2) insights.push(`@${best.profile.username} tem o maior engajamento: cada post rende interações equivalentes a ${decimal(best.analysis.engagementRate!)}% dos seguidores.`);
  return insights;
}
