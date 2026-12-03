import sharp from 'sharp';
import { COMMUNITY_PHOTO_MAX_SIDE } from '../photo';

export type CommunityPhoto = { bytes: Uint8Array; width: number; height: number };

/**
 * Confere o conteúdo, corrige a orientação e reduz a foto da publicação para no máximo 1600px,
 * sem cortar. Guarda em WebP, sem os metadados da foto (incluindo a localização do celular).
 */
export async function normalizeCommunityPhoto(bytes: Uint8Array): Promise<CommunityPhoto | null> {
  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'warning' });
    const { format, pages } = await image.metadata();
    if (!format || !['jpeg', 'png', 'webp'].includes(format) || (pages ?? 1) > 1) return null;
    const { data, info } = await image
      .rotate()
      .resize(COMMUNITY_PHOTO_MAX_SIDE, COMMUNITY_PHOTO_MAX_SIDE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: new Uint8Array(data), width: info.width, height: info.height };
  } catch {
    return null;
  }
}
