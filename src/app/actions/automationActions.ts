'use server';

import { revalidatePath } from 'next/cache';
import {
  deleteAiConnection, getWorkspaceAutomation, listTakenTimes, saveAiConnection, saveCaptionGuide, savePostingQueue, updateAiModel,
} from '@/src/data/automation';
import { getWorkspaceContext, type WorkspaceRole } from '@/src/data/workspaces';
import { AI_MODELS, isModelOf } from '@/src/libs/aiModels';
import { getCurrentUser } from '@/src/libs/authSession';
import { MAX_CAPTION_GUIDE } from '@/src/libs/captionPrompt';
import { AiProviderError, checkAnthropicKey } from '@/src/libs/captionProviders';
import { MAX_QUEUE_REQUEST, nextFreeSlots, parsePostingQueue } from '@/src/libs/postingQueue';
import { hasSocialTokenEncryptionKey } from '@/src/libs/socialTokenCrypto';
import { canCreateWorkspacePosts, canManageWorkspace } from '@/src/libs/workspacePermissions';

type Failure = { success: false; error: string };
type Result<T = object> = ({ success: true } & T) | Failure;

async function run<T extends object>(allowed: (role: WorkspaceRole) => boolean, work: (workspaceId: string, userId: string) => Promise<Result<T>>): Promise<Result<T>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sua sessão expirou. Entre novamente.' };
  try {
    const workspace = await getWorkspaceContext(user.uid, user.email);
    if (!allowed(workspace.role)) return { success: false, error: 'Seu papel nesta equipe não permite esta alteração.' };
    return await work(workspace.workspaceId, user.uid);
  } catch (error) {
    if (error instanceof AiProviderError) return { success: false, error: error.message };
    console.error('Erro na automação:', error instanceof Error ? error.message : 'desconhecido');
    return { success: false, error: 'Não foi possível concluir agora. Tente de novo.' };
  }
}

export async function connectAnthropicAction(key: string): Promise<Result> {
  return run(canManageWorkspace, async (workspaceId, userId) => {
    const value = typeof key === 'string' ? key.trim() : '';
    if (!/^sk-ant-[\w-]{20,300}$/.test(value)) return { success: false, error: 'A chave da Anthropic começa com "sk-ant-". Copie a chave inteira.' };
    if (!hasSocialTokenEncryptionKey()) return { success: false, error: 'O servidor ainda não tem a chave de criptografia configurada.' };
    await checkAnthropicKey(value, AI_MODELS.anthropic[0].id);
    await saveAiConnection(workspaceId, userId, 'anthropic', value);
    revalidatePath('/settings/automation');
    return { success: true };
  });
}

export async function updateAiModelAction(model: string): Promise<Result> {
  return run(canManageWorkspace, async (workspaceId) => {
    const { ai } = await getWorkspaceAutomation(workspaceId);
    if (!ai || !isModelOf(ai.provider, model) || !(await updateAiModel(workspaceId, ai.provider, model))) return { success: false, error: 'Este modelo não está disponível.' };
    revalidatePath('/settings/automation');
    return { success: true };
  });
}

export async function disconnectAiAction(): Promise<Result> {
  return run(canManageWorkspace, async (workspaceId) => {
    await deleteAiConnection(workspaceId);
    revalidatePath('/settings/automation');
    return { success: true };
  });
}

export async function saveCaptionGuideAction(guide: string): Promise<Result> {
  return run(canManageWorkspace, async (workspaceId) => {
    if (typeof guide !== 'string' || guide.length > MAX_CAPTION_GUIDE) return { success: false, error: `Use até ${MAX_CAPTION_GUIDE} caracteres.` };
    await saveCaptionGuide(workspaceId, guide.trim());
    revalidatePath('/settings/automation');
    return { success: true };
  });
}

export async function savePostingQueueAction(input: unknown): Promise<Result> {
  return run(canManageWorkspace, async (workspaceId) => {
    const queue = parsePostingQueue(input);
    if (!queue) return { success: false, error: 'Confira os horários: cada um precisa de uma hora e de ao menos um dia.' };
    await savePostingQueue(workspaceId, queue);
    revalidatePath('/settings/automation');
    return { success: true };
  });
}

/** Free slots for posts that still have no date. Nothing is reserved until they are saved. */
export async function nextQueueSlotsAction(count: number, alsoTaken: string[] = [], ignorePostId?: string): Promise<Result<{ slots: string[] }>> {
  return run<{ slots: string[] }>(canCreateWorkspacePosts, async (workspaceId) => {
    if (!Number.isInteger(count) || count < 1 || count > MAX_QUEUE_REQUEST || !Array.isArray(alsoTaken) || alsoTaken.length > MAX_QUEUE_REQUEST * 2
      || !alsoTaken.every((value) => typeof value === 'string' && Number.isFinite(Date.parse(value)))
      || (ignorePostId !== undefined && !/^[a-f\d]{24}$/i.test(ignorePostId))) return { success: false, error: 'Pedido de horários inválido.' };
    const { queue } = await getWorkspaceAutomation(workspaceId);
    if (!queue?.slots.length) return { success: false, error: 'A fila ainda não tem horários. Crie os seus em Automação.' };
    const taken = [...await listTakenTimes(workspaceId, ignorePostId), ...alsoTaken];
    const slots = nextFreeSlots(queue, { taken, now: Date.now(), count });
    return slots.length ? { success: true, slots } : { success: false, error: 'Não há horário livre na fila nos próximos 12 meses.' };
  });
}
