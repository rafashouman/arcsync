import sharp from 'sharp';

// Instagram only publishes JPG, so still PNG and WEBP images are stored as JPG.
const CONVERTIBLE_TYPES = new Set(['image/png', 'image/webp']);
const MAX_PIXELS = 100_000_000;

/** Returns the JPG version, or null when the file should be stored as it came. */
export async function convertToJpeg(bytes: Buffer, type: string): Promise<Buffer | null> {
  if (!CONVERTIBLE_TYPES.has(type)) return null;
  const image = sharp(bytes, { limitInputPixels: MAX_PIXELS });
  const { pages = 1 } = await image.metadata();
  // An animation would lose every frame but the first.
  if (pages > 1) return null;
  return image
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
}
