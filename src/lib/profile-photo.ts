import { versionedSrc } from '@/lib/storage-version';

const PHOTO_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const PHOTO_PATH = '/perfil/foto/';

/** Store a same-origin photo path without exposing the bucket. */
export function profilePhotoUrl(id: string): string {
  if (!PHOTO_ID.test(id)) {
    throw new Error('Invalid profile photo ID');
  }

  return `${PHOTO_PATH}${id}`;
}

/** Recognize the persisted photo path and the same path emitted by the avatar. */
export function profilePhotoId(url: string | null | undefined): string | null {
  if (!url?.startsWith(PHOTO_PATH)) {
    return null;
  }

  const id = url.slice(PHOTO_PATH.length, PHOTO_PATH.length + 36);
  if (!PHOTO_ID.test(id)) {
    return null;
  }

  const path = profilePhotoUrl(id);
  return url === path || url === versionedSrc(path, id) ? id : null;
}

export function profilePhotoKey(userId: string, id: string): string {
  const owner = userId.replace(/[^\w-]/g, '');
  if (!owner || !PHOTO_ID.test(id)) {
    throw new Error('Invalid profile photo key');
  }

  return `avatars/${owner}/${id}.webp`;
}

export function profilePhotoSrc(image: string): string {
  const id = profilePhotoId(image);
  return id ? versionedSrc(profilePhotoUrl(id), id) : image;
}
