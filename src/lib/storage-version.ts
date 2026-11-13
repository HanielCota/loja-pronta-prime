/** Expose the unique file name without its storage directory. */
export function storageKeyVersion(storageKey: string): string {
  return storageKey.slice(storageKey.lastIndexOf('/') + 1);
}

export const PRIVATE_MEDIA_CACHE = 'private, no-store';

const PRIVATE_MEDIA_VERSION_PREFIX = 'access-';

export function matchesStorageVersion(version: string, storageKey: string): boolean {
  const fileName = storageKeyVersion(storageKey);
  return version === fileName || version === `${PRIVATE_MEDIA_VERSION_PREFIX}${fileName}`;
}

/** Change the cache key for links issued under the current access policy. */
export function versionedSrc(path: string, version: string | null | undefined): string {
  return version
    ? `${path}?v=${encodeURIComponent(`${PRIVATE_MEDIA_VERSION_PREFIX}${version}`)}`
    : path;
}
