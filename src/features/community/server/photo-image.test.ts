import { describe, expect, test } from 'bun:test';
import sharp from 'sharp';
import { normalizeCommunityPhoto } from './photo-image';

describe('normalização da foto da comunidade', () => {
  test('JPEG, PNG e WebP viram WebP sem EXIF, sem cortar', async () => {
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const input = await sharp({
        create: { width: 3200, height: 1600, channels: 3, background: 'red' },
      })
        .toFormat(format)
        .toBuffer();
      const photo = await normalizeCommunityPhoto(input);
      expect(photo).not.toBeNull();
      expect(photo!.width).toBe(1600);
      expect(photo!.height).toBe(800);
      const result = await sharp(photo!.bytes).metadata();
      expect(result.format).toBe('webp');
      expect(result.exif).toBeUndefined();
    }
  });

  test('corrige a orientação do celular e não aumenta fotos pequenas', async () => {
    const input = await sharp({
      create: { width: 400, height: 300, channels: 3, background: 'blue' },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const photo = await normalizeCommunityPhoto(input);
    expect(photo).toMatchObject({ width: 300, height: 400 });
  });

  test('recusa arquivos falsos, vazios, SVG e GIF', async () => {
    const gif = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } })
      .gif()
      .toBuffer();
    for (const input of [
      new Uint8Array(),
      new TextEncoder().encode('não é uma foto'),
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>'),
      gif,
    ]) {
      expect(await normalizeCommunityPhoto(input)).toBeNull();
    }
  });
});
