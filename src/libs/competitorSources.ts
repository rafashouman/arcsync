import 'server-only';

import { PERIOD_DAYS, type InstagramPost, type InstagramProfile, type YouTubeChannel, type YouTubeVideo } from '@/src/libs/competitorMetrics';
import { isRecord, requestJson } from '@/src/libs/socialOAuth';

/** The message is ready to be shown. */
export class CompetitorError extends Error {}

const POSTS_PER_PAGE = 50;
const MAX_PAGES = 3;
const RECENT_VIDEOS = 10;
const POST_FIELDS = 'id,caption,timestamp,like_count,comments_count,view_count,media_type,media_product_type,permalink';

const list = (value: unknown) => Array.isArray(value) ? value.filter(isRecord) : [];
const record = (value: unknown) => isRecord(value) ? value : {};
const text = (value: unknown) => typeof value === 'string' ? value : '';
/** YouTube sends its counts as text. */
const count = (value: unknown) => {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
};
const excerpt = (value: unknown, max: number) => {
  const line = text(value).replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

function instagramError(body: unknown): CompetitorError {
  const error = record(record(body).error);
  const code = Number(error.code);
  if (code === 110 || Number(error.error_subcode) === 2207013) return new CompetitorError('Perfil não encontrado. Confira o nome: só perfis comerciais ou de criador, sem restrição de idade, podem ser consultados.');
  if (code === 190) return new CompetitorError('A autorização do Instagram expirou. Reconecte a conta em Contas sociais.');
  if ([4, 17, 32, 613].includes(code)) return new CompetitorError('A Meta limitou as consultas por enquanto. Tente de novo em uma hora.');
  if (code === 10 || (code >= 200 && code < 300)) return new CompetitorError('A Meta não autorizou esta consulta. Reconecte o Instagram em Contas sociais e aceite todas as permissões.');
  console.error('Consulta de concorrente no Instagram recusada:', code || 'sem código', Number(error.error_subcode) || '');
  return new CompetitorError('O Instagram não respondeu como esperado. Tente de novo mais tarde.');
}

function instagramPost(media: Record<string, unknown>): InstagramPost[] {
  const at = Date.parse(text(media.timestamp).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (!text(media.id) || !Number.isFinite(at)) return [];
  const link = text(media.permalink);
  return [{
    id: text(media.id),
    at: new Date(at).toISOString(),
    format: media.media_product_type === 'REELS' ? 'Reel' : media.media_type === 'CAROUSEL_ALBUM' ? 'Carrossel' : media.media_type === 'VIDEO' ? 'Vídeo' : 'Foto',
    likes: count(media.like_count),
    comments: count(media.comments_count),
    views: count(media.view_count),
    caption: excerpt(media.caption, 120),
    link: link.startsWith('https://www.instagram.com/') ? link : '',
  }];
}

export async function fetchInstagramProfile(account: { id: string; accessToken: string; version: string }, username: string, now = Date.now()): Promise<InstagramProfile> {
  // The username goes inside the query, so nothing but a plain name may reach it.
  if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new CompetitorError('Nome de perfil inválido.');
  const oldest = now - (PERIOD_DAYS + 1) * 86_400_000;
  let profile: InstagramProfile | null = null;
  let cursor = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(`https://graph.facebook.com/${account.version}/${account.id}`);
    url.searchParams.set('fields', `business_discovery.username(${username}){username,name,followers_count,media_count,media${cursor && `.after(${cursor})`}.limit(${POSTS_PER_PAGE}){${POST_FIELDS}}}`);
    const { ok, body } = await requestJson('Instagram', url, { headers: { Authorization: `Bearer ${account.accessToken}` } });
    const found = record(record(body).business_discovery);
    if (!ok || !text(found.username)) throw instagramError(body);
    const media = record(found.media);
    const posts = list(media.data).flatMap(instagramPost);
    profile ??= { username: text(found.username), name: excerpt(found.name, 80), followers: count(found.followers_count) ?? 0, totalPosts: count(found.media_count) ?? 0, posts: [], complete: false };
    profile.posts.push(...posts);
    const next = text(record(record(media.paging).cursors).after);
    const last = posts.at(-1);
    if (!last || Date.parse(last.at) < oldest || !/^[\w=-]+$/.test(next)) return { ...profile, complete: true };
    cursor = next;
  }
  return profile!;
}

async function youTube(path: string, params: Record<string, string>, accessToken: string) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const { ok, status, body } = await requestJson('YouTube', url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (ok) return list(record(body).items);
  const reason = text(list(record(record(body).error).errors)[0]?.reason);
  // A channel without videos has no uploads list.
  if (reason === 'playlistNotFound') return [];
  if (/quota|rateLimit/i.test(reason)) throw new CompetitorError('O limite diário de consultas ao YouTube acabou. Ele volta de madrugada.');
  if (status === 401 || status === 403) throw new CompetitorError('O YouTube não autorizou a consulta. Reconecte a conta em Contas sociais.');
  console.error('Consulta de concorrente no YouTube recusada:', status, reason);
  throw new CompetitorError('O YouTube não respondeu como esperado. Tente de novo mais tarde.');
}

export async function fetchYouTubeChannel(accessToken: string, channel: { id: string } | { handle: string }): Promise<YouTubeChannel> {
  const [found] = await youTube('channels', { part: 'snippet,statistics,contentDetails', ...('id' in channel ? { id: channel.id } : { forHandle: channel.handle }) }, accessToken);
  if (!found) throw new CompetitorError('Canal não encontrado. Confira o nome ou busque pelo assunto.');
  const statistics = record(found.statistics);
  const uploads = text(record(record(found.contentDetails).relatedPlaylists).uploads);
  const items = uploads ? await youTube('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: String(RECENT_VIDEOS) }, accessToken) : [];
  const ids = items.map((item) => text(record(item.contentDetails).videoId)).filter((id) => /^[\w-]{11}$/.test(id));
  const videos = ids.length ? await youTube('videos', { part: 'snippet,statistics', id: ids.join(',') }, accessToken) : [];
  return {
    id: text(found.id),
    title: text(record(found.snippet).title),
    subscribers: statistics.hiddenSubscriberCount === true ? null : count(statistics.subscriberCount),
    totalVideos: count(statistics.videoCount) ?? 0,
    totalViews: count(statistics.viewCount) ?? 0,
    videos: videos.map((video): YouTubeVideo => {
      const numbers = record(video.statistics);
      return { id: text(video.id), title: text(record(video.snippet).title), at: text(record(video.snippet).publishedAt), views: count(numbers.viewCount), likes: count(numbers.likeCount), comments: count(numbers.commentCount) };
    }).sort((a, b) => b.at.localeCompare(a.at)),
  };
}

export interface ChannelResult { id: string; title: string; description: string }

export async function searchYouTubeChannels(accessToken: string, query: string): Promise<ChannelResult[]> {
  const items = await youTube('search', { part: 'snippet', type: 'channel', q: query, maxResults: '10', regionCode: 'BR', relevanceLanguage: 'pt' }, accessToken);
  return items.flatMap((item) => {
    const id = text(record(item.id).channelId);
    const snippet = record(item.snippet);
    return /^UC[\w-]{22}$/.test(id) ? [{ id, title: text(snippet.title), description: excerpt(snippet.description, 140) }] : [];
  });
}
