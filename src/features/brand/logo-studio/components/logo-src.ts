import { BRAND_PATH } from '../../steps';
import { versionedSrc } from '@/lib/storage-version';

/** Build the private preview URL for a saved studio image. */
export function logoSrc(imageId: string): string {
  return versionedSrc(`${BRAND_PATH}/imagens/${encodeURIComponent(imageId)}`, imageId);
}
