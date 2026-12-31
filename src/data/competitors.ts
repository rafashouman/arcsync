import 'server-only';

import { getDefaultInstagramAccountForWorkspace, listInstagramAccountsForWorkspace } from '@/src/data/accounts';
import { getDefaultSocialAccountForWorkspace } from '@/src/data/socialAccounts';
import type { CompetitorPlatform, InstagramProfile, YouTubeChannel } from '@/src/libs/competitorMetrics';
import { CompetitorError, fetchInstagramProfile, fetchYouTubeChannel } from '@/src/libs/competitorSources';
import { INSTAGRAM_INSIGHTS_SCOPE, isInstagramInsightsEnabled } from '@/src/libs/instagramOAuth';
import { connectDB } from '@/src/libs/mongodb';
import { PlatformPublishError } from '@/src/libs/publishTypes';
import { SocialOAuthProviderError } from '@/src/libs/socialOAuth';
import { decryptSocialToken } from '@/src/libs/socialTokenCrypto';
import { getValidSocialAccessToken } from '@/src/libs/socialTokens';
import { YOUTUBE_READONLY_SCOPE } from '@/src/libs/youtubeOAuth';
import { Competitor, CompetitorSnapshot } from '@/src/models/Competitor';

export const MAX_COMPETITORS = 10;
const FRESH_MS = 6 * 60 * 60_000;
const REFRESH_MS = 15 * 60_000;

interface ProfileOf { instagram: InstagramProfile; youtube: YouTubeChannel }
export interface CompetitorSummary { id: string; platform: CompetitorPlatform; externalId: string }
export interface Reading<T> { data: T | null; checkedAt: string | null; error: string }

async function requireDatabase() {
  if (!(await connectDB())) throw new Error('MongoDB precisa estar configurado para acompanhar concorrentes.');
}

export async function listCompetitors(workspaceId: string): Promise<CompetitorSummary[]> {
  await requireDatabase();
  const competitors = await Competitor.find({ workspaceId }).select('platform externalId').sort({ createdAt: 1 }).lean();
  return competitors.map(({ _id, platform, externalId }) => ({ id: String(_id), platform: platform as CompetitorPlatform, externalId }));
}

/** Why each network cannot be read right now, or null when it can. */
export async function getCompetitorAccess(workspaceId: string) {
  const [instagram, youtube] = await Promise.all([
    listInstagramAccountsForWorkspace(workspaceId).then((accounts) => accounts.find(({ isDefault }) => isDefault)),
    getDefaultSocialAccountForWorkspace(workspaceId, 'youtube'),
  ]);
  const instagramReady = instagram?.permissions.includes(INSTAGRAM_INSIGHTS_SCOPE);
  return {
    ownUsername: instagramReady ? instagram!.accountName.toLowerCase() : null,
    instagram: instagramReady ? null
      : !isInstagramInsightsEnabled() ? 'A consulta de concorrentes no Instagram ainda não foi liberada neste Arcsync.'
        : instagram ? 'Reconecte o Instagram em Contas sociais para aceitar a permissão nova, que libera esta consulta.'
          : 'Conecte uma conta profissional do Instagram em Contas sociais.',
    youtube: !youtube ? 'Conecte um canal do YouTube em Contas sociais.'
      : youtube.permissions.includes(YOUTUBE_READONLY_SCOPE) ? null : 'Reconecte o YouTube em Contas sociais e aceite a leitura do canal.',
  };
}

async function readNetwork(workspaceId: string, platform: CompetitorPlatform, externalId: string): Promise<ProfileOf[CompetitorPlatform]> {
  if (platform === 'youtube') {
    return fetchYouTubeChannel(await getValidSocialAccessToken(workspaceId, 'youtube'), externalId.startsWith('@') ? { handle: externalId.slice(1) } : { id: externalId });
  }
  const account = await getDefaultInstagramAccountForWorkspace(workspaceId);
  if (!account || new Date(account.expiresAt).getTime() <= Date.now()) throw new CompetitorError('A autorização do Instagram expirou. Reconecte a conta em Contas sociais.');
  return fetchInstagramProfile({
    id: account.platformAccountId,
    accessToken: decryptSocialToken(account.encryptedAccessToken),
    version: process.env.INSTAGRAM_GRAPH_API_VERSION?.trim() || 'v26.0',
  }, externalId);
}

async function saveSnapshot(workspaceId: string, platform: CompetitorPlatform, externalId: string, data: ProfileOf[CompetitorPlatform]) {
  await CompetitorSnapshot.updateOne({ workspaceId, platform, externalId }, { $set: { data, checkedAt: new Date(), refreshRequested: false } }, { upsert: true });
}

export function competitorErrorMessage(error: unknown) {
  if (error instanceof CompetitorError || error instanceof PlatformPublishError || error instanceof SocialOAuthProviderError) return error.message;
  console.error('Erro ao consultar concorrente:', error instanceof Error ? error.message : 'desconhecido');
  return 'Não foi possível consultar agora. Tente de novo.';
}

/** Reads the network at most every six hours. An old reading is better than none. */
export async function readCompetitor<P extends CompetitorPlatform>(workspaceId: string, platform: P, externalId: string): Promise<Reading<ProfileOf[P]>> {
  await requireDatabase();
  const saved = await CompetitorSnapshot.findOne({ workspaceId, platform, externalId }).lean();
  const previous = saved ? { data: saved.data as ProfileOf[P], checkedAt: new Date(saved.checkedAt).toISOString() } : { data: null, checkedAt: null };
  if (saved && !saved.refreshRequested && Date.now() - new Date(saved.checkedAt).getTime() < FRESH_MS) return { ...previous, error: '' };
  try {
    const data = await readNetwork(workspaceId, platform, externalId) as ProfileOf[P];
    await saveSnapshot(workspaceId, platform, externalId, data);
    return { data, checkedAt: new Date().toISOString(), error: '' };
  } catch (error) {
    return { ...previous, error: competitorErrorMessage(error) };
  }
}

/** Looks the profile up before saving it, so a typo never enters the list. */
export async function addCompetitor(workspaceId: string, addedBy: string, platform: CompetitorPlatform, wanted: string) {
  await requireDatabase();
  if (await Competitor.countDocuments({ workspaceId, platform }) >= MAX_COMPETITORS) throw new CompetitorError(`Você pode acompanhar até ${MAX_COMPETITORS} perfis em cada rede.`);
  if (platform === 'instagram' && (await getCompetitorAccess(workspaceId)).ownUsername === wanted) throw new CompetitorError('Este é o seu perfil. Ele já entra na comparação.');
  const data = await readNetwork(workspaceId, platform, wanted);
  const externalId = 'username' in data ? data.username.toLowerCase() : data.id;
  await Competitor.updateOne({ workspaceId, platform, externalId }, { $setOnInsert: { addedBy } }, { upsert: true, runValidators: true });
  await saveSnapshot(workspaceId, platform, externalId, data);
  return 'username' in data ? `@${data.username}` : data.title;
}

export async function removeCompetitor(workspaceId: string, id: string) {
  await requireDatabase();
  const removed = await Competitor.findOneAndDelete({ _id: id, workspaceId }).lean();
  if (removed) await CompetitorSnapshot.deleteOne({ workspaceId, platform: removed.platform, externalId: removed.externalId });
  return Boolean(removed);
}

/** Readings from the last minutes stay: asking again would only spend the limit. */
export async function requestCompetitorRefresh(workspaceId: string) {
  await requireDatabase();
  const result = await CompetitorSnapshot.updateMany({ workspaceId, checkedAt: { $lt: new Date(Date.now() - REFRESH_MS) } }, { $set: { refreshRequested: true } });
  return result.matchedCount;
}
