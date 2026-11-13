/** Video slots in the member journey. `minWatch` is the fraction required to enable Continue. */
export const VIDEOS = {
  orientacao: {
    title: 'Vídeo de orientação',
    where: 'No fim da conversa inicial, antes da marca',
    minWatch: 0.75,
  },
  'conta-na-shopee': {
    title: 'Como abrir sua conta de vendedora na Shopee',
    where: 'No passo a passo de abrir a conta na Shopee',
    // The written guide remains available before playback.
    minWatch: 0,
  },
} as const;

export type VideoSlot = keyof typeof VIDEOS;

export function isVideoSlot(value: string): value is VideoSlot {
  return Object.hasOwn(VIDEOS, value);
}

export const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm' } as const;
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const CAPTIONS_MAX_BYTES = 1024 * 1024;
