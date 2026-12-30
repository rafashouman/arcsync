import 'server-only';

import { connectDB } from '@/src/libs/mongodb';
import { AI_MODELS, isModelOf, type AiProvider } from '@/src/libs/aiModels';
import type { AiCredentials } from '@/src/libs/captionProviders';
import { parsePostingQueue, type PostingQueue } from '@/src/libs/postingQueue';
import { decryptSocialToken, encryptSocialToken } from '@/src/libs/socialTokenCrypto';
import { AiConnection } from '@/src/models/AiConnection';
import { Post, type IPost } from '@/src/models/Post';
import { Workspace } from '@/src/models/Workspace';

export interface AiConnectionSummary { provider: AiProvider; model: string; keyHint: string }

async function requireDatabase() {
  if (!(await connectDB())) throw new Error('MongoDB precisa estar configurado para a automação.');
}

export async function getWorkspaceAutomation(workspaceId: string): Promise<{ queue: PostingQueue | null; captionGuide: string; ai: AiConnectionSummary | null }> {
  await requireDatabase();
  const [workspace, connection] = await Promise.all([
    Workspace.findById(workspaceId).select('postingQueue captionGuide').lean(),
    AiConnection.findOne({ workspaceId }).select('provider model keyHint').lean(),
  ]);
  return {
    queue: parsePostingQueue(workspace?.postingQueue),
    captionGuide: workspace?.captionGuide ?? '',
    ai: connection ? { provider: connection.provider as AiProvider, model: connection.model, keyHint: connection.keyHint } : null,
  };
}

export async function savePostingQueue(workspaceId: string, queue: PostingQueue) {
  await requireDatabase();
  await Workspace.updateOne({ _id: workspaceId }, { $set: { postingQueue: queue } });
}

export async function saveCaptionGuide(workspaceId: string, captionGuide: string) {
  await requireDatabase();
  await Workspace.updateOne({ _id: workspaceId }, { $set: { captionGuide } });
}

/** Every moment already used by a scheduled post or planned by a draft. */
export async function listTakenTimes(workspaceId: string, ignorePostId?: string): Promise<string[]> {
  await requireDatabase();
  const posts = await Post.find({
    workspaceId,
    deletedAt: null,
    status: { $in: ['draft', 'pending', 'processing'] },
    ...(ignorePostId ? { _id: { $ne: ignorePostId } } : {}),
  }).select('scheduledFor suggestedFor destinations.scheduledFor').lean() as Pick<IPost, 'scheduledFor' | 'suggestedFor' | 'destinations'>[];
  return posts.flatMap((post) => [post.scheduledFor, post.suggestedFor, ...(post.destinations ?? []).map((destination) => destination.scheduledFor)])
    .flatMap((value) => value ? [new Date(value).toISOString()] : []);
}

export async function saveAiConnection(workspaceId: string, connectedBy: string, provider: AiProvider, key: string) {
  await requireDatabase();
  const current = await AiConnection.findOne({ workspaceId }).select('provider model').lean();
  // Connecting again, to swap the key, keeps the chosen model.
  const model = current?.provider === provider && isModelOf(provider, current.model) ? current.model : AI_MODELS[provider][0].id;
  await AiConnection.updateOne(
    { workspaceId },
    { $set: { provider, model, connectedBy, encryptedKey: encryptSocialToken(key), keyHint: key.slice(-4) } },
    { upsert: true, runValidators: true },
  );
}

export async function updateAiModel(workspaceId: string, provider: AiProvider, model: string) {
  await requireDatabase();
  return (await AiConnection.updateOne({ workspaceId, provider }, { $set: { model } })).matchedCount === 1;
}

export async function deleteAiConnection(workspaceId: string) {
  await requireDatabase();
  await AiConnection.deleteOne({ workspaceId });
}

export async function getAiCredentials(workspaceId: string): Promise<AiCredentials | null> {
  await requireDatabase();
  const connection = await AiConnection.findOne({ workspaceId }).select('+encryptedKey provider model').lean();
  if (!connection) return null;
  const provider = connection.provider as AiProvider;
  return {
    provider,
    key: decryptSocialToken(connection.encryptedKey),
    // A model we stopped offering falls back to the default.
    model: isModelOf(provider, connection.model) ? connection.model : AI_MODELS[provider][0].id,
  };
}
