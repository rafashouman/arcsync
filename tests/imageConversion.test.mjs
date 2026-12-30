import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { convertToJpeg } from '../src/libs/imageConversion.ts';

const transparent = { create: { width: 40, height: 30, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } };

test('turns PNG and WEBP into JPG with transparency over white', async () => {
  for (const type of ['png', 'webp']) {
    const jpeg = await convertToJpeg(await sharp(transparent).toFormat(type).toBuffer(), `image/${type}`);
    const { format, width, height } = await sharp(jpeg).metadata();
    assert.deepEqual([format, width, height], ['jpeg', 40, 30]);
    const pixel = await sharp(jpeg).raw().toBuffer();
    assert.ok(pixel[0] > 250 && pixel[1] > 250 && pixel[2] > 250);
  }
});

test('leaves other files alone and refuses a broken image', async () => {
  assert.equal(await convertToJpeg(Buffer.from('video'), 'video/mp4'), null);
  assert.equal(await convertToJpeg(Buffer.from('gif'), 'image/gif'), null);
  await assert.rejects(convertToJpeg(Buffer.from('not an image'), 'image/png'));
});
