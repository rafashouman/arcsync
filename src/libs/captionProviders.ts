import 'server-only';

import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider } from '@/src/libs/aiModels';
import {
  buildCaptionPrompt, buildCaptionSystem, CAPTION_SCHEMA, parseCaptionReply,
  type CaptionRequest, type GeneratedCaption,
} from '@/src/libs/captionPrompt';

export type AiErrorCode = 'key' | 'credits' | 'limit' | 'other';
/** The message is safe to show: it never carries the key or the provider's raw reply. */
export class AiProviderError extends Error {
  constructor(readonly code: AiErrorCode, message: string) { super(message); }
}

export interface AiCredentials { provider: AiProvider; key: string; model: string }

// Nginx drops a request after 60 s, so give up and explain before it does.
const TIMEOUT_MS = 50_000;
const MAX_OUTPUT_TOKENS = 8000;

function describeFailure(status: number | undefined, detail: string): AiProviderError {
  if (status === 402 || /credit balance|insufficient credits/i.test(detail)) {
    return new AiProviderError('credits', 'A conta de IA conectada está sem créditos ou chegou ao limite de gasto. Ajuste isso no site do provedor.');
  }
  if (status === 401) return new AiProviderError('key', 'O provedor de IA recusou a chave. Conecte a conta de novo em Automação.');
  if (status === 403) return new AiProviderError('key', 'A conta de IA não tem permissão ou limite para este modelo. Confira a chave no site do provedor ou escolha outro modelo em Automação.');
  if (status === 404) return new AiProviderError('key', 'Este modelo não está disponível na conta de IA conectada. Escolha outro em Automação.');
  if (status === 429) return new AiProviderError('limit', 'O provedor de IA pediu uma pausa. Espere um minuto e tente de novo.');
  return new AiProviderError('other', 'A IA não respondeu agora. Tente de novo em instantes.');
}

function anthropicClient(key: string, fetchImpl?: typeof fetch) {
  // An explicit address keeps the server's own ANTHROPIC_BASE_URL out of a customer's request.
  return new Anthropic({ apiKey: key, baseURL: 'https://api.anthropic.com', maxRetries: 0, timeout: TIMEOUT_MS, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}

function fromSdkError(error: unknown) {
  if (error instanceof Anthropic.APIError) return describeFailure(error.status, error.message);
  return error;
}

/** Looks the model up, which is free, to prove that the key works. */
export async function checkAnthropicKey(key: string, model: string, fetchImpl?: typeof fetch) {
  try {
    await anthropicClient(key, fetchImpl).models.retrieve(model);
  } catch (error) {
    throw fromSdkError(error);
  }
}

async function askAnthropic({ key, model }: AiCredentials, system: string, prompt: string, images: string[], fetchImpl?: typeof fetch) {
  // Haiku has no server-side fallback. The others retry a declined request on another model.
  const fallback = model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const };
  try {
    const message = await anthropicClient(key, fetchImpl).beta.messages.create({
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      ...fallback,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: CAPTION_SCHEMA } },
      system,
      messages: [{
        role: 'user',
        content: [
          ...images.map((data) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })),
          { type: 'text' as const, text: prompt },
        ],
      }],
    });
    if (message.stop_reason === 'refusal') throw new AiProviderError('other', 'A IA recusou escrever sobre este conteúdo. Mude o tema ou escreva a legenda.');
    if (message.stop_reason !== 'end_turn') return '';
    return message.content.flatMap((block) => block.type === 'text' ? block.text : []).join('');
  } catch (error) {
    throw fromSdkError(error);
  }
}

async function askOpenRouter({ key, model }: AiCredentials, system: string, prompt: string, images: string[], fetchImpl: typeof fetch = fetch) {
  let response: Response;
  let body: { error?: { code?: number; message?: string }; choices?: { error?: { code?: number; message?: string }; finish_reason?: string; message?: { content?: unknown } }[] };
  try {
    response = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        reasoning: { effort: 'medium' },
        // Only route to hosts that honour the schema.
        provider: { require_parameters: true },
        response_format: { type: 'json_schema', json_schema: { name: 'legenda', strict: true, schema: CAPTION_SCHEMA } },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: [...images.map((data) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${data}` } })), { type: 'text', text: prompt }] },
        ],
      }),
    });
    body = await response.json();
  } catch {
    throw describeFailure(undefined, '');
  }
  const choice = body.choices?.[0];
  // A failure while writing arrives inside a reply with status 200.
  const error = body.error ?? choice?.error;
  if (!response.ok || error) throw describeFailure(response.ok ? error?.code : response.status, error?.message ?? '');
  if (choice?.finish_reason === 'content_filter') throw new AiProviderError('other', 'A IA recusou escrever sobre este conteúdo. Mude o tema ou escreva a legenda.');
  return typeof choice?.message?.content === 'string' ? choice.message.content : '';
}

/** Images are base64 JPEG, without the data: prefix. */
export async function generateCaption(
  credentials: AiCredentials,
  request: CaptionRequest,
  options: { guide: string; images: string[]; fetchImpl?: typeof fetch },
): Promise<GeneratedCaption> {
  const ask = credentials.provider === 'anthropic' ? askAnthropic : askOpenRouter;
  const reply = await ask(credentials, buildCaptionSystem(options.guide), buildCaptionPrompt(request, options.images.length), options.images, options.fetchImpl);
  const caption = parseCaptionReply(reply);
  if (!caption) throw new AiProviderError('other', 'A IA devolveu uma resposta incompleta. Tente de novo.');
  return caption;
}
