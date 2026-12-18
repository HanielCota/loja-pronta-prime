import { describe, expect, it } from 'bun:test';
import sharp from 'sharp';
import { encodeSetupLogo, SETUP_LOGO_MAX_BYTES } from './setup-logo';

async function noisyPng(size: number) {
  // Ruído não comprime: o pior caso pro limite de tamanho.
  const pixels = Buffer.alloc(size * size * 3);
  for (let index = 0; index < pixels.length; index += 1) pixels[index] = (index * 7919) % 256;
  return new Uint8Array(
    await sharp(pixels, { raw: { width: size, height: size, channels: 3 } })
      .png()
      .toBuffer(),
  );
}

describe('encodeSetupLogo', () => {
  it('sends a square JPEG inside the SellBridge logo limit', async () => {
    const logo = await encodeSetupLogo(await noisyPng(1024));

    expect(logo?.mime).toBe('image/jpeg');
    const bytes = Buffer.from(logo?.base64 ?? '', 'base64');
    expect(bytes.length).toBeGreaterThan(0);
    expect(bytes.length).toBeLessThanOrEqual(SETUP_LOGO_MAX_BYTES);
    expect(logo?.base64.length ?? Infinity).toBeLessThanOrEqual(32_768);
    const metadata = await sharp(bytes).metadata();
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(metadata.height);
  });

  it('skips an image that is not a PNG', async () => {
    const jpeg = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#4c1d95' },
    })
      .jpeg()
      .toBuffer();

    expect(await encodeSetupLogo(new Uint8Array(jpeg))).toBeNull();
  });

  it('skips bytes that are not an image', async () => {
    expect(await encodeSetupLogo(new TextEncoder().encode('não é imagem'))).toBeNull();
  });
});
