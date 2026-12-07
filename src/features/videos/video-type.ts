import type { VIDEO_TYPES } from '@/config/videos';

/** Recognize the MP4 file type box and the EBML signature used by WebM. */
export function videoType(bytes: Uint8Array): keyof typeof VIDEO_TYPES | null {
  if (
    bytes.length > 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'video/mp4';
  }

  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm';
  }

  return null;
}
