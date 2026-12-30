import './server-only-register.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { AI_MODELS } from '../src/libs/aiModels.ts';
import { buildCaptionPrompt, buildCaptionSystem, parseCaptionReply, parseCaptionRequest } from '../src/libs/captionPrompt.ts';
import { createOpenRouterAuthorization, exchangeOpenRouterCode } from '../src/libs/openRouterOAuth.ts';

process.env.ANTHROPIC_AUTH_TOKEN = 'token-do-servidor';
process.env.ANTHROPIC_BASE_URL = 'https://proxy.example';
const { AiProviderError, checkAnthropicKey, generateCaption } = await import('../src/libs/captionProviders.ts');

const request = { platforms: ['instagram', 'youtube'], theme: 'promo pizza', text: '' };
const answer = JSON.stringify({ caption: 'Hoje tem pizza.', youtubeTitle: 'Pizza de hoje' });
const claude = (body, status = 200) => Response.json({ id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: 'end_turn', usage: {}, ...body }, { status });
const anthropic = (model = 'claude-opus-5-6') => ({ provider: 'anthropic', key: 'sk-ant-cliente', model });
const openrouter = { provider: 'openrouter', key: 'sk-or-cliente', model: 'anthropic/claude-opus-5.6' };
const spy = (reply) => {
  const calls = [];
  return { calls, fetchImpl: async (url, init) => { calls.push({ url: String(url), headers: new Headers(init.headers), body: init.body && JSON.parse(init.body) }); return reply(); } };
};

test('asks Anthropic with the customer key only, never the server credentials', async () => {
  const { calls, fetchImpl } = spy(() => claude({ content: [{ type: 'text', text: answer }] }));
  assert.deepEqual(await generateCaption(anthropic(), request, { guide: 'Nunca cite preço.', images: ['AAAA'], fetchImpl }), { caption: 'Hoje tem pizza.', youtubeTitle: 'Pizza de hoje' });
  const [{ url, headers, body }] = calls;
  assert.ok(url.startsWith('https://api.anthropic.com/v1/messages'));
  assert.equal(headers.get('authorization'), 'Bearer sk-ant-cliente');
  assert.match(headers.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
  assert.equal(body.fallbacks, 'default');
  assert.equal(body.messages[0].content[0].source.data, 'AAAA');
  assert.match(body.system, /Nunca cite preço\./);
});

test('does not send a fallback with Haiku, which has none', async () => {
  const { calls, fetchImpl } = spy(() => claude({ content: [{ type: 'text', text: answer }] }));
  await generateCaption(anthropic('claude-haiku-5-5'), request, { guide: '', images: [], fetchImpl });
  assert.equal('fallbacks' in calls[0].body, false);
  assert.equal(calls[0].headers.get('anthropic-beta'), null);
});

test('asks OpenRouter for the same schema', async () => {
  const { calls, fetchImpl } = spy(() => Response.json({ choices: [{ finish_reason: 'stop', message: { content: answer } }] }));
  assert.equal((await generateCaption(openrouter, request, { guide: '', images: ['AAAA'], fetchImpl })).caption, 'Hoje tem pizza.');
  assert.equal(calls[0].headers.get('authorization'), 'Bearer sk-or-cliente');
  assert.equal(calls[0].body.response_format.json_schema.strict, true);
  assert.equal(calls[0].body.messages[1].content[0].image_url.url, 'data:image/jpeg;base64,AAAA');
});

test('explains each failure without showing the provider reply', async () => {
  const problem = (status, message) => () => Response.json({ type: 'error', error: { type: 'x', code: status, message } }, { status });
  const cases = [
    [anthropic(), problem(401, 'invalid x-api-key'), 'key'],
    [anthropic(), problem(400, 'Your credit balance is too low'), 'credits'],
    [anthropic(), problem(529, 'Overloaded'), 'other'],
    [anthropic(), () => claude({ stop_reason: 'refusal' }), 'other'],
    [anthropic(), () => claude({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"capt' }] }), 'other'],
    [openrouter, problem(402, 'Insufficient credits'), 'credits'],
    [openrouter, problem(429, 'slow down'), 'limit'],
    [openrouter, () => Response.json({ choices: [{ error: { code: 502, message: 'segredo' }, message: { content: answer } }] }), 'other'],
    [openrouter, () => new Response('<html>', { status: 502 }), 'other'],
    [openrouter, () => { throw new TypeError('fetch failed'); }, 'other'],
  ];
  for (const [credentials, reply, code] of cases) {
    await assert.rejects(generateCaption(credentials, request, { guide: '', images: [], fetchImpl: async () => reply() }), (error) => {
      assert.ok(error instanceof AiProviderError);
      assert.equal(error.code, code);
      assert.doesNotMatch(error.message, /segredo|x-api-key|Overloaded|sk-/);
      return true;
    });
  }
  await assert.rejects(checkAnthropicKey('sk-ant-errada', AI_MODELS.anthropic[0].id, async () => problem(401, 'no')()), { code: 'key' });
});

test('writes for one network or for all, and keeps the brand guide in the system prompt', () => {
  const all = buildCaptionPrompt({ ...request, text: 'Fatia a R$ 10' }, 2);
  assert.match(all, /Instagram, YouTube/);
  assert.match(all, /<texto_atual>Fatia a R\$ 10<\/texto_atual>/);
  const one = buildCaptionPrompt({ ...request, target: 'tiktok' }, 0);
  assert.match(one, /TikTok/);
  assert.doesNotMatch(one, /Instagram/);
  assert.doesNotMatch(buildCaptionSystem('  '), /instrucoes_da_marca/);
});

test('accepts only well-formed requests and replies', () => {
  const valid = { ...request, images: ['data:image/jpeg;base64,AAAA'] };
  assert.deepEqual(parseCaptionRequest(valid).platforms, ['instagram', 'youtube']);
  for (const change of [{ platforms: ['orkut'] }, { target: 'x' }, { theme: 1 }, { text: 'a'.repeat(5001) }, { images: ['https://interno/'] }, { images: Array(5).fill(valid.images[0]) }]) assert.equal(parseCaptionRequest({ ...valid, ...change }), null);
  assert.equal(parseCaptionReply('{"caption":"  "}'), null);
  assert.equal(parseCaptionReply('null'), null);
  assert.equal(parseCaptionReply(JSON.stringify({ caption: 'Oi', youtubeTitle: 'a'.repeat(200) })).youtubeTitle.length, 100);
});

test('builds the OpenRouter sign-in with PKCE and exchanges the code', async () => {
  const { url, state, verifier } = createOpenRouterAuthorization('https://app.example/api/ai/openrouter/callback');
  const params = new URL(url).searchParams;
  assert.equal(params.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(params.get('state'), state);
  assert.equal(url.includes(verifier), false);
  const { calls, fetchImpl } = spy(() => Response.json({ key: 'sk-or-novo' }));
  assert.equal(await exchangeOpenRouterCode('codigo', verifier, fetchImpl), 'sk-or-novo');
  assert.deepEqual(calls[0].body, { code: 'codigo', code_verifier: verifier, code_challenge_method: 'S256' });
  await assert.rejects(exchangeOpenRouterCode('codigo', verifier, async () => Response.json({ error: 'x' }, { status: 403 })), /403/);
});
