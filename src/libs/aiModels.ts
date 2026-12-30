export type AiProvider = 'openrouter' | 'anthropic';
export interface AiModelOption { id: string; label: string }

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = { openrouter: 'OpenRouter', anthropic: 'Anthropic' };

/** Every model here reads images and follows a JSON schema. The first is the default. */
export const AI_MODELS: Record<AiProvider, AiModelOption[]> = {
  anthropic: [
    { id: 'claude-opus-5-6', label: 'Claude Opus 5.6 · mais caprichado' },
    { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6 · metade do preço' },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 · mais barato' },
  ],
  openrouter: [
    { id: 'anthropic/claude-opus-5.6', label: 'Claude Opus 5.6 · mais caprichado' },
    { id: 'anthropic/claude-sonnet-5.6', label: 'Claude Sonnet 5.6 · metade do preço' },
    { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5 · mais barato' },
    { id: 'openai/gpt-5.6-terra', label: 'GPT-5.6 Terra' },
    { id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  ],
};

export function isModelOf(provider: AiProvider, model: unknown): model is string {
  return AI_MODELS[provider].some(({ id }) => id === model);
}
