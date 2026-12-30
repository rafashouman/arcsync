import sharp from 'sharp';
import { getAiCredentials, getWorkspaceAutomation } from '@/src/data/automation';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { isSameOrigin } from '@/src/libs/authRequest';
import { getCurrentUser } from '@/src/libs/authSession';
import { parseCaptionRequest } from '@/src/libs/captionPrompt';
import { AiProviderError, generateCaption } from '@/src/libs/captionProviders';
import { canCreateWorkspacePosts } from '@/src/libs/workspacePermissions';

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function readBody(request: Request) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  if (!reader) return null;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; } catch { return null; }
}

/** Decoding again proves that it is a picture, and caps what the customer pays to send. */
async function cleanImage(dataUrl: string) {
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const image = await sharp(bytes, { limitInputPixels: 20_000_000 }).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return image.toString('base64');
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply({ error: 'Origem da solicitação inválida.' }, 403);
  const user = await getCurrentUser();
  if (!user) return reply({ error: 'Sua sessão expirou. Entre novamente.' }, 401);
  try {
    const workspace = await getWorkspaceContext(user.uid, user.email);
    if (!canCreateWorkspacePosts(workspace.role)) return reply({ error: 'Seu papel não permite criar publicações.' }, 403);
    const input = parseCaptionRequest(await readBody(request));
    if (!input) return reply({ error: 'Não foi possível ler este pedido de legenda.' }, 400);
    if (!input.images.length && !input.theme.trim() && !input.text.trim()) return reply({ error: 'Adicione uma mídia ou escreva o tema para a IA ter de onde partir.' }, 400);
    const credentials = await getAiCredentials(workspace.workspaceId);
    if (!credentials) return reply({ error: 'Conecte a sua conta de IA em Automação para escrever legendas.', stop: true }, 409);
    let images: string[];
    try {
      images = await Promise.all(input.images.map(cleanImage));
    } catch {
      return reply({ error: 'Não foi possível ler a imagem desta publicação.' }, 400);
    }
    const { captionGuide } = await getWorkspaceAutomation(workspace.workspaceId);
    return reply(await generateCaption(credentials, input, { guide: captionGuide, images }));
  } catch (error) {
    // A key or credit problem hits every post alike, so the batch should not go on.
    if (error instanceof AiProviderError) return reply({ error: error.message, stop: error.code !== 'other' }, 502);
    console.error('Erro ao gerar legenda:', error instanceof Error ? error.message : 'desconhecido');
    return reply({ error: 'Não foi possível escrever a legenda agora.' }, 500);
  }
}
