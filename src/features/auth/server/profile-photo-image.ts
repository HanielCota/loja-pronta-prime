import sharp from 'sharp';

/**
 * Verify the image format, correct orientation and crop to a 512px square.
 * WebP output omits the original metadata, including location.
 */
export async function normalizeProfilePhoto(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'warning' });
    const { format, pages } = await image.metadata();
    if ((format !== 'jpeg' && format !== 'png' && format !== 'webp') || (pages ?? 1) > 1) {
      return null;
    }
    return await image.rotate().resize(512, 512, { fit: 'cover' }).webp({ quality: 85 }).toBuffer();
  } catch {
    return null;
  }
}
