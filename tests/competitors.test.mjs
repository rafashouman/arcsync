import './server-only-register.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { analyzeInstagram, competitorInsights, parseInstagramUsername, parseYouTubeChannel } from '../src/libs/competitorMetrics.ts';
import { fetchInstagramProfile, fetchYouTubeChannel, searchYouTubeChannels } from '../src/libs/competitorSources.ts';
import { createInstagramAuthorizationUrl } from '../src/libs/instagramOAuth.ts';

const ZONE = 'America/Sao_Paulo';
const NOW = Date.parse('2027-01-20T15:00:00Z');
const CHANNEL = `UC${'a'.repeat(22)}`;
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; delete process.env.INSTAGRAM_INSIGHTS_ENABLED; });

function answer(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push(new URL(url)); assert.match(init.headers.Authorization, /^Bearer /); assert.ok(!String(url).includes('segredo')); return handler(new URL(url), calls.length); };
  return calls;
}
const post = (at, more = {}) => ({ id: at, at, format: 'Foto', likes: 10, comments: 2, views: null, caption: '', link: '', ...more });
const profile = (username, posts, followers = 1000) => ({ username, name: '', followers, totalPosts: posts.length, posts, complete: true });

test('reads names and links, and refuses anything else', () => {
  for (const text of ['pizza.da_vila', ' @Pizza.da_vila ', 'https://www.instagram.com/pizza.da_vila/?hl=pt', 'instagram.com/pizza.da_vila']) assert.equal(parseInstagramUsername(text), 'pizza.da_vila');
  for (const text of ['', 'pizza da vila', 'a){id}', 'https://www.instagram.com/p/abc/', 'x'.repeat(31), 'https://evil.com/pizza']) assert.equal(parseInstagramUsername(text), null);
  assert.deepEqual(parseYouTubeChannel('https://www.youtube.com/@Confeitaria/videos'), { handle: 'Confeitaria' });
  assert.deepEqual(parseYouTubeChannel('@Confeitaria'), { handle: 'Confeitaria' });
  assert.deepEqual(parseYouTubeChannel(`youtube.com/channel/${CHANNEL}?x=1`), { id: CHANNEL });
  for (const text of ['confeitaria', '', 'https://www.youtube.com/watch?v=abc']) assert.equal(parseYouTubeChannel(text), null);
});

test('counts posts by local day, over exactly 28 days', () => {
  const { days, last7, last28, perWeek, lastPostAt } = analyzeInstagram(profile('a', [
    post('2027-01-21T02:30:00Z'), // still the 20th in São Paulo
    post('2027-01-14T12:00:00Z'), post('2027-01-13T12:00:00Z'), post('2026-12-24T03:00:00Z'), post('2026-12-24T02:59:00Z'),
  ]), ZONE, NOW);
  assert.equal(days.length, 28);
  assert.deepEqual([days[0].date, days.at(-1).date], ['2026-12-24', '2027-01-20']);
  assert.equal(days.at(-1).count, 1);
  assert.deepEqual([last7, last28, perWeek], [2, 4, 1]);
  assert.equal(lastPostAt, '2027-01-21T02:30:00Z');
});

test('hidden likes never count as zero', () => {
  const result = analyzeInstagram(profile('a', [post('2027-01-19T12:00:00Z', { likes: null }), post('2027-01-18T12:00:00Z', { likes: 90, comments: 10 })]), ZONE, NOW);
  assert.equal(result.averageLikes, 90);
  assert.equal(result.averageInteractions, 100);
  assert.equal(result.engagementRate, 10);
  assert.equal(result.topPosts.length, 1);
  const silent = analyzeInstagram(profile('b', [post('2027-01-19T12:00:00Z', { likes: null })]), ZONE, NOW);
  assert.deepEqual([silent.averageInteractions, silent.engagementRate], [null, null]);
  const empty = analyzeInstagram(profile('c', [], 0), ZONE, NOW);
  assert.deepEqual([empty.last28, empty.averageLikes, empty.engagementRate, empty.lastPostAt, empty.usualWeekday], [0, null, null, null, null]);
});

test('a favourite day or time needs a clear lead', () => {
  const usual = (...dates) => { const { usualWeekday, usualTime } = analyzeInstagram(profile('a', dates.map((at) => post(at))), ZONE, NOW); return [usualWeekday, usualTime]; };
  assert.deepEqual(usual('2027-01-18T12:00:00Z', '2027-01-11T12:00:00Z', '2027-01-04T12:00:00Z', '2027-01-05T23:00:00Z'), ['na segunda', 'de manhã (6h às 12h)']);
  assert.deepEqual(usual('2027-01-18T12:00:00Z', '2027-01-11T12:00:00Z', '2027-01-05T23:00:00Z', '2027-01-12T23:00:00Z'), [null, null]);
  assert.deepEqual(usual('2027-01-18T12:00:00Z', '2027-01-11T12:00:00Z'), [null, null]);
});

test('insights follow the numbers and stay quiet without them', () => {
  const entry = (username, posts, followers) => { const data = profile(username, posts, followers); return { profile: data, analysis: analyzeInstagram(data, ZONE, NOW) }; };
  const days = (count, more) => Array.from({ length: count }, (_, index) => post(new Date(NOW - (index + 1) * 86_400_000).toISOString(), more));
  assert.deepEqual(competitorInsights(null, [entry('a', [])]), []);
  const reels = entry('reels', days(8, { format: 'Reel', likes: 98 }));
  const photos = entry('fotos', days(8, { likes: 48 }));
  const texts = competitorInsights(entry('eu', days(4)), [reels, photos]);
  assert.match(texts[0], /Você publica 1 por semana, menos que seus concorrentes \(2 em média\)/);
  assert.match(texts[1], /Reel é o formato com mais resposta.*2 vezes.*Foto/);
  assert.match(texts[2], /@reels tem o maior engajamento: .* 10% dos seguidores/);
});

test('reads an Instagram profile page by page until the period ends', async () => {
  const media = (at, more) => ({ id: at, timestamp: at, media_type: 'IMAGE', permalink: 'https://www.instagram.com/p/1/', ...more });
  const calls = answer((url, call) => Response.json({ business_discovery: {
    username: 'pizza', name: 'Pizza', followers_count: 500, media_count: 90,
    media: call === 1
      ? { data: [media('2027-01-19T12:00:00+0000', { media_type: 'VIDEO', media_product_type: 'REELS', like_count: 5, comments_count: 1, view_count: 900, caption: 'x'.repeat(300) })], paging: { cursors: { after: 'QVFI_a=' } } }
      : { data: [media('2026-11-01T12:00:00+0000', { permalink: 'https://evil.example/' })], paging: { cursors: { after: 'QVFI_b=' } } },
  } }));
  const result = await fetchInstagramProfile({ id: '17', accessToken: 'segredo', version: 'v26.0' }, 'pizza', NOW);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].hostname, 'graph.facebook.com');
  assert.match(calls[0].searchParams.get('fields'), /^business_discovery\.username\(pizza\)\{.*media\.limit\(50\)\{/);
  assert.match(calls[1].searchParams.get('fields'), /media\.after\(QVFI_a=\)\.limit/);
  assert.equal(result.complete, true);
  assert.deepEqual([result.posts[0].format, result.posts[0].views, result.posts[0].caption.length], ['Reel', 900, 120]);
  assert.deepEqual([result.posts[1].likes, result.posts[1].link], [null, '']);
  await assert.rejects(fetchInstagramProfile({ id: '17', accessToken: 'segredo', version: 'v26.0' }, 'a){id}'), /inválido/);
  assert.equal(calls.length, 2);
});

test('explains what Meta refused', async () => {
  const read = () => fetchInstagramProfile({ id: '17', accessToken: 'segredo', version: 'v26.0' }, 'pizza', NOW);
  for (const [error, message] of [[{ code: 110, error_subcode: 2207013 }, /não encontrado/], [{ code: 190 }, /expirou/], [{ code: 4 }, /limitou/], [{ code: 10 }, /não autorizou/]]) {
    answer(() => Response.json({ error }, { status: 400 }));
    await assert.rejects(read(), message);
  }
});

test('YouTube keeps the original numbers, newest first', async () => {
  const calls = answer((url) => Response.json({ items: {
    '/youtube/v3/channels': [{ id: CHANNEL, snippet: { title: 'Doces' }, statistics: { subscriberCount: '1230', hiddenSubscriberCount: false, videoCount: '42', viewCount: '99999' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }],
    '/youtube/v3/playlistItems': [{ contentDetails: { videoId: 'aaaaaaaaaaa' } }, { contentDetails: { videoId: 'bbbbbbbbbbb' } }],
    '/youtube/v3/videos': [{ id: 'aaaaaaaaaaa', snippet: { title: 'Antigo', publishedAt: '2027-01-01T00:00:00Z' }, statistics: { viewCount: '7' } }, { id: 'bbbbbbbbbbb', snippet: { title: 'Novo', publishedAt: '2027-01-02T00:00:00Z' }, statistics: { viewCount: '9', likeCount: '0' } }],
  }[url.pathname] }));
  const channel = await fetchYouTubeChannel('segredo', { handle: 'Doces' });
  assert.equal(calls[0].searchParams.get('forHandle'), 'Doces');
  assert.deepEqual([channel.subscribers, channel.totalVideos], [1230, 42]);
  assert.deepEqual(channel.videos.map(({ title, likes }) => [title, likes]), [['Novo', 0], ['Antigo', null]]);
});

test('YouTube hidden subscribers, empty channels, quota and search', async () => {
  answer((url) => url.pathname.endsWith('/channels')
    ? Response.json({ items: [{ id: CHANNEL, snippet: { title: 'Vazio' }, statistics: { hiddenSubscriberCount: true, subscriberCount: '0' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] })
    : Response.json({ error: { errors: [{ reason: 'playlistNotFound' }] } }, { status: 404 }));
  const channel = await fetchYouTubeChannel('segredo', { id: CHANNEL });
  assert.deepEqual([channel.subscribers, channel.videos], [null, []]);
  answer(() => Response.json({ items: [] }));
  await assert.rejects(fetchYouTubeChannel('segredo', { handle: 'nada' }), /não encontrado/);
  answer(() => Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }));
  await assert.rejects(searchYouTubeChannels('segredo', 'doces'), /limite diário/);
  const calls = answer(() => Response.json({ items: [{ id: { channelId: CHANNEL }, snippet: { title: 'Doces', description: 'oi' } }, { id: { videoId: 'x' } }] }));
  assert.deepEqual(await searchYouTubeChannels('segredo', 'doces'), [{ id: CHANNEL, title: 'Doces', description: 'oi' }]);
  assert.equal(calls[0].searchParams.get('type'), 'channel');
});

test('asks Meta for the extra permission only when it is switched on', () => {
  const config = { clientId: '1', clientSecret: 'x', redirectUri: 'https://a.example/api/social/meta/callback', graphApiVersion: 'v26.0', loginMode: 'facebook' };
  const scope = () => createInstagramAuthorizationUrl(config, 's').searchParams.get('scope');
  assert.doesNotMatch(scope(), /manage_insights/);
  process.env.INSTAGRAM_INSIGHTS_ENABLED = 'true';
  assert.match(scope(), /instagram_basic.*instagram_manage_insights/);
});
