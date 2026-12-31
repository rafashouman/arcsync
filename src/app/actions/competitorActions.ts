'use server';

import { revalidatePath } from 'next/cache';
import { consumeAuthRateLimit } from '@/src/data/auth';
import { addCompetitor, competitorErrorMessage, removeCompetitor, requestCompetitorRefresh } from '@/src/data/competitors';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { parseInstagramUsername, parseYouTubeChannel } from '@/src/libs/competitorMetrics';
import { searchYouTubeChannels, type ChannelResult } from '@/src/libs/competitorSources';
import { getValidSocialAccessToken } from '@/src/libs/socialTokens';
import { canCreateWorkspacePosts } from '@/src/libs/workspacePermissions';

type Result<T = object> = ({ success: true } & T) | { success: false; error: string };

const HOUR = 60 * 60_000;
// Google gives the whole Arcsync 100 channel searches a day.
const DAILY_SEARCHES = 10;

async function run<T extends object>(work: (workspaceId: string, userId: string) => Promise<Result<T>>): Promise<Result<T>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sua sessão expirou. Entre novamente.' };
  try {
    const workspace = await getWorkspaceContext(user.uid, user.email);
    if (!canCreateWorkspacePosts(workspace.role)) return { success: false, error: 'Seu papel nesta equipe não permite alterar os concorrentes.' };
    return await work(workspace.workspaceId, user.uid);
  } catch (error) {
    return { success: false, error: competitorErrorMessage(error) };
  }
}

export async function addCompetitorAction(platform: string, input: string): Promise<Result<{ name: string }>> {
  return run<{ name: string }>(async (workspaceId, userId) => {
    const value = typeof input === 'string' ? input.slice(0, 200) : '';
    let wanted: string | null;
    if (platform === 'instagram') wanted = parseInstagramUsername(value);
    else {
      const channel = platform === 'youtube' ? parseYouTubeChannel(value) : null;
      wanted = channel && ('id' in channel ? channel.id : `@${channel.handle}`);
    }
    if (!wanted || (platform !== 'instagram' && platform !== 'youtube')) return { success: false, error: 'Digite o @ do perfil ou cole o link dele.' };
    if (!(await consumeAuthRateLimit('competitor-add', workspaceId, 30, HOUR)).allowed) return { success: false, error: 'Muitas consultas seguidas. Tente de novo em uma hora.' };
    const name = await addCompetitor(workspaceId, userId, platform, wanted);
    revalidatePath('/competitors');
    return { success: true, name };
  });
}

export async function searchChannelsAction(input: string): Promise<Result<{ channels: ChannelResult[] }>> {
  return run<{ channels: ChannelResult[] }>(async (workspaceId) => {
    const query = typeof input === 'string' ? input.trim().slice(0, 100) : '';
    if (query.length < 2) return { success: false, error: 'Digite um nome ou assunto para buscar.' };
    const accessToken = await getValidSocialAccessToken(workspaceId, 'youtube');
    if (!(await consumeAuthRateLimit('competitor-search', workspaceId, DAILY_SEARCHES, 24 * HOUR)).allowed) return { success: false, error: `São até ${DAILY_SEARCHES} buscas por dia. Você ainda pode adicionar pelo @ ou pelo link do canal.` };
    return { success: true, channels: await searchYouTubeChannels(accessToken, query) };
  });
}

export async function removeCompetitorAction(id: string): Promise<Result> {
  return run(async (workspaceId) => {
    if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id) || !(await removeCompetitor(workspaceId, id))) return { success: false, error: 'Este perfil já não está na lista.' };
    revalidatePath('/competitors');
    return { success: true };
  });
}

export async function refreshCompetitorsAction(): Promise<Result> {
  return run(async (workspaceId) => {
    if (!(await requestCompetitorRefresh(workspaceId))) return { success: false, error: 'Os números foram consultados há menos de 15 minutos.' };
    revalidatePath('/competitors');
    return { success: true };
  });
}
