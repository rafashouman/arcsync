import { MAX_CAPTION_IMAGES, type CaptionRequest, type GeneratedCaption } from '@/src/libs/captionPrompt';

export type CaptionResult = ({ success: true } & GeneratedCaption) | { success: false; error: string; stop: boolean };
export interface CaptionMedia { url: string; isVideo: boolean }

const MAX_SIDE = 1024;
const MEDIA_TIMEOUT_MS = 15_000;

function toJpeg(source: CanvasImageSource, width: number, height: number) {
  if (!width || !height) throw new Error('Mídia sem tamanho.');
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas indisponível.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

async function readImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return toJpeg(image, image.naturalWidth, image.naturalHeight);
}

function waitFor(video: HTMLVideoElement, event: string, start: () => void) {
  return new Promise<void>((resolve, reject) => {
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', failed);
      settle();
    };
    const done = () => finish(resolve);
    const failed = () => finish(() => reject(new Error('Vídeo ilegível.')));
    const timer = setTimeout(failed, MEDIA_TIMEOUT_MS);
    video.addEventListener(event, done);
    video.addEventListener('error', failed);
    start();
  });
}

async function readFrames(url: string, count: number) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    await waitFor(video, 'loadeddata', () => { video.src = url; });
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    const frames: string[] = [];
    for (let index = 0; index < count; index++) {
      // Evenly spread, away from the first and last frames, which are often black.
      await waitFor(video, 'seeked', () => { video.currentTime = length * (index + 0.5) / count; });
      frames.push(toJpeg(video, video.videoWidth, video.videoHeight));
    }
    return frames;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

/** Small pictures of the post. Media this browser cannot open is left out. */
async function readMedia(media: CaptionMedia[]) {
  const images: string[] = [];
  for (const { url, isVideo } of media.slice(0, MAX_CAPTION_IMAGES)) {
    try {
      images.push(...(isVideo ? await readFrames(url, media.length === 1 ? 3 : 1) : [await readImage(url)]));
    } catch { /* The caption can still come from the theme and the text. */ }
  }
  return images;
}

export async function requestCaption(request: CaptionRequest, media: CaptionMedia[]): Promise<CaptionResult> {
  const images = await readMedia(media);
  if (media.length && !images.length && !request.theme.trim() && !request.text.trim()) {
    return { success: false, stop: false, error: 'Este navegador não consegue abrir a mídia. Escreva o tema na legenda e tente de novo.' };
  }
  try {
    const response = await fetch('/api/ai/caption', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request, images }),
    });
    const body = await response.json();
    return response.ok
      ? { success: true, caption: body.caption, youtubeTitle: body.youtubeTitle }
      : { success: false, stop: Boolean(body.stop), error: body.error };
  } catch {
    return { success: false, stop: false, error: 'Não foi possível falar com o Arcsync. Confira a conexão e tente de novo.' };
  }
}
