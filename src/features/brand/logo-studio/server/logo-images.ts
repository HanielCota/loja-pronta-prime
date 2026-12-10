import { storageKeyVersion } from '@/lib/storage-version';
import { openAiImage } from '@/server/ai/images';
import { storage } from '@/server/storage';
import { logoImagePrompt } from '../image-prompt';
import type { LogoBrief } from '../model';
import type { LogoTweak } from '../tweaks';

/** Studio image IDs appear in the member URL. */
const IMAGE_ID = /^[a-z0-9-]{8,40}$/;

export function isLogoImageId(value: string): boolean {
  return IMAGE_ID.test(value);
}

export function logoImageKey(userId: string, imageId: string): string {
  const owner = userId.replace(/[^\w-]/g, '');
  if (!owner || !isLogoImageId(imageId)) {
    throw new Error('Invalid logo image key');
  }

  return `logos/${owner}/${imageId}.png`;
}

/** Recover the preview ID from the stored PNG key. */
export function imageIdFromKey(key: string): string | null {
  const fileName = storageKeyVersion(key);
  if (!fileName.endsWith('.png')) {
    return null;
  }

  const id = fileName.slice(0, -4);
  return isLogoImageId(id) ? id : null;
}

/** Generate a logo from the studio brief. */
export function drawLogo(
  brief: LogoBrief,
  storeName: string,
  tweak?: LogoTweak,
): Promise<Uint8Array> {
  return openAiImage(logoImagePrompt(brief, storeName, tweak));
}

// A 1024px RGBA image has 4 MiB of raw pixels. Leave room for PNG encoding and legacy metadata.
export const STORED_LOGO_MAX_BYTES = 8 * 1024 * 1024;

/** Store a new PNG under a unique key in the account's logo namespace. */
export async function storeLogoImage(userId: string, png: Uint8Array): Promise<string> {
  if (!png.length || png.length > STORED_LOGO_MAX_BYTES) {
    throw new Error('Invalid logo size');
  }

  const key = logoImageKey(userId, crypto.randomUUID());
  await storage().put(key, png, 'image/png');
  return key;
}
