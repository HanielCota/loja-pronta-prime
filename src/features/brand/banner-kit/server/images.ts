import { readStorageObject } from '@/server/storage/read-object';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { renderBanner } from './render';
import type { BannerDraft, BannerVariant } from '../model';

type BannerImage = {
  userId: string;
  revision: string;
  fingerprint: string;
  variant: BannerVariant;
  draft: BannerDraft;
  name: string;
  logoKey: string;
};

/** Bounded process cache; callers must authorize the account and revision before every read. */
export function createBannerImageCache({
  readLogo = (key: string) => readStorageObject(key, STORED_LOGO_MAX_BYTES),
  render = renderBanner,
  now = Date.now,
  maxBytes = 8 * 1024 * 1024,
  maxEntries = 64,
  concurrency = 2,
  maxPending = 16,
  maxPendingPerUser = 4,
  ttlMs = 5 * 60_000,
} = {}) {
  if (
    [maxBytes, maxEntries, concurrency, maxPending, maxPendingPerUser, ttlMs].some(
      (limit) => !Number.isSafeInteger(limit) || limit <= 0,
    )
  ) {
    throw new RangeError('Invalid banner image cache limit');
  }

  const cached = new Map<string, { bytes: Uint8Array; expiresAt: number }>();
  const pending = new Map<string, Promise<Uint8Array | null>>();
  const pendingByUser = new Map<string, number>();
  const waiting: (() => void)[] = [];
  let byteCount = 0;
  let active = 0;

  function remove(key: string) {
    const entry = cached.get(key);
    if (entry) byteCount -= entry.bytes.byteLength;
    cached.delete(key);
  }

  async function generate(input: BannerImage) {
    if (active >= concurrency) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      const logo = await readLogo(input.logoKey);
      return logo ? await render(input.draft, input.name, logo, input.variant) : null;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  return async (input: BannerImage): Promise<Uint8Array | null> => {
    const key = JSON.stringify([input.userId, input.revision, input.fingerprint, input.variant]);
    const hit = cached.get(key);
    if (hit && hit.expiresAt > now()) {
      cached.delete(key);
      cached.set(key, hit);
      return hit.bytes;
    }

    if (hit) {
      remove(key);
    }

    const known = pending.get(key);
    if (known) return known;
    const userPending = pendingByUser.get(input.userId) ?? 0;
    if (pending.size >= maxPending || userPending >= maxPendingPerUser) {
      throw new BannerQueueFullError();
    }

    pendingByUser.set(input.userId, userPending + 1);
    const result = generate(input)
      .then((bytes) => {
        if (bytes && bytes.byteLength <= maxBytes) {
          while (
            cached.size &&
            (cached.size >= maxEntries || byteCount + bytes.byteLength > maxBytes)
          )
            remove(cached.keys().next().value!);
          cached.set(key, { bytes, expiresAt: now() + ttlMs });
          byteCount += bytes.byteLength;
        }
        return bytes;
      })
      .finally(() => {
        pending.delete(key);
        const remaining = (pendingByUser.get(input.userId) ?? 1) - 1;
        if (remaining > 0) {
          pendingByUser.set(input.userId, remaining);
        } else {
          pendingByUser.delete(input.userId);
        }
      });
    pending.set(key, result);
    return result;
  };
}

export class BannerQueueFullError extends Error {
  constructor() {
    super('Banner generation queue is full.');
    this.name = 'BannerQueueFullError';
  }
}

export const readBannerImage = createBannerImageCache();
