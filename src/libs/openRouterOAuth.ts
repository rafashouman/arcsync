import { createHash, randomBytes } from 'crypto';

export const OPENROUTER_STATE_COOKIE = 'arcsync_openrouter_state';
export const OPENROUTER_VERIFIER_COOKIE = 'arcsync_openrouter_verifier';
export const OPENROUTER_COOKIE_PATH = '/api/ai/openrouter';
/** A starting point in US dollars. The customer changes it on OpenRouter's page. */
const SUGGESTED_LIMIT = '10';

export function createOpenRouterAuthorization(callbackUrl: string) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL('https://openrouter.ai/auth');
  url.search = new URLSearchParams({
    callback_url: callbackUrl,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    key_label: 'Arcsync',
    limit: SUGGESTED_LIMIT,
    state,
  }).toString();
  return { url: url.toString(), state, verifier };
}

export async function exchangeOpenRouterCode(code: string, verifier: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const response = await fetchImpl('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => null) as { key?: unknown } | null;
  if (!response.ok || typeof body?.key !== 'string' || !body.key) throw new Error(`O OpenRouter não entregou a chave (HTTP ${response.status}).`);
  return body.key;
}
