import { storageKeyVersion, versionedSrc } from '@/lib/storage-version';

/** Use the unique file name without exposing its storage directory. */
export function courseCoverVersion(storageKey: string): string {
  return storageKeyVersion(storageKey);
}

export function courseCoverSrc(trackId: string, storageKey: string): string {
  return versionedSrc(
    `/api/sll/course-cover/${encodeURIComponent(trackId)}`,
    courseCoverVersion(storageKey),
  );
}
