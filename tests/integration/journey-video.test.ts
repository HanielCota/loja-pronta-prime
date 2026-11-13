import { afterAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { eq, sql } from 'drizzle-orm';
import { CAPTIONS_MAX_BYTES } from '@/config/videos';
import { PRIVATE_MEDIA_CACHE, storageKeyVersion } from '@/lib/storage-version';
import { db } from '@/server/db';
import { manualProductGrants, session, studentProducts, user, videos } from '@/server/db/schema';
import type { StoredStream } from '@/server/storage';
import { rejectionMessage } from '../support/rejection';

const slot = 'orientacao';
const userId = 'journey-video-fixture';
const sessionId = 'journey-video-session';
const original = Buffer.from('0000ftyp0000X');
const objects = new Map<string, Uint8Array>();
const put = mock(async (key: string, bytes: Uint8Array) => {
  objects.set(key, bytes);
});
const remove = mock(async (key: string) => {
  objects.delete(key);
});
const stream = mock(
  async (key: string, range?: string, _signal?: AbortSignal): Promise<StoredStream | null> => {
    const bytes = objects.get(key);
    if (!bytes) {
      return null;
    }

    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
    const segment = range ? bytes.subarray(Number(first), Number(last) + 1) : bytes;
    return {
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(segment);
          controller.close();
        },
      }),
      length: segment.length,
      contentRange: range ? `bytes ${first}-${last}/${bytes.length}` : undefined,
      contentType: undefined,
    };
  },
);
mock.module('@/server/storage', () => ({ storage: () => ({ put, remove, stream }) }));
mock.module('@/features/auth/server/session', () => ({
  getActiveSession: async () => ({ user: { id: userId }, session: { id: sessionId } }),
  needsFirstPassword: () => false,
}));

const { saveVideo, getVideo } = await import('@/features/videos/server/videos');
const { GET } = await import('@/app/(member)/loja-pronta/videos/[slot]/route');

function request(query = '', headers?: HeadersInit) {
  const url = `http://localhost/loja-pronta/videos/${slot}${query}`;
  return GET(new Request(url, headers ? { headers } : undefined), {
    params: Promise.resolve({ slot }),
  });
}

beforeEach(async () => {
  await db.delete(videos).where(eq(videos.slot, slot));
  await db.delete(user).where(eq(user.id, userId));
  await db.insert(user).values({
    id: userId,
    name: 'Video fixture',
    email: `${userId}@example.invalid`,
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: sessionId,
    userId,
    token: crypto.randomUUID(),
    expiresAt: new Date(Date.now() + 600_000),
    updatedAt: new Date(),
  });
  await db.insert(studentProducts).values({ userId, product: 'loja-pronta' });
  await db.insert(manualProductGrants).values({ userId, product: 'loja-pronta' });
  objects.clear();
  put.mockClear();
  remove.mockClear();
  stream.mockClear();
});

afterAll(async () => {
  await db.delete(videos).where(eq(videos.slot, slot));
  await db.delete(user).where(eq(user.id, userId));
  await db.$client.end();
});

test('concurrent releases keep the video and captions paired and remove displaced objects', async () => {
  await saveVideo(slot, original, 'WEBVTT\n\noriginal');
  await Promise.all(
    ['A', 'B', 'C'].map((value) =>
      saveVideo(slot, Buffer.from(`0000ftyp0000${value}`), `WEBVTT\n\n${value}`),
    ),
  );

  const current = (await getVideo(slot))!;
  expect(objects.size).toBe(2);
  expect(current.captionsKey).toBe(current.key.replace(/\.mp4$/, '.vtt'));
  expect(Buffer.from(objects.get(current.captionsKey!)!).toString().at(-1)).toBe(
    Buffer.from(objects.get(current.key)!).toString().at(-1),
  );
  await saveVideo(slot, original);
  expect((await getVideo(slot))?.captionsKey).toBe(current.captionsKey);
  expect(objects.size).toBe(2);
});

test('invalid or failed captions leave the current publication and its files in place', async () => {
  await saveVideo(slot, original, 'WEBVTT\n\noriginal');
  const current = await getVideo(slot);
  const keys = [...objects.keys()];
  expect(await saveVideo(slot, original, 'WEBVTTinvalid')).toMatchObject({ ok: false });
  expect([...objects.keys()]).toEqual(keys);
  put.mockImplementationOnce(async (key, bytes) => {
    objects.set(key, bytes);
  });
  put.mockRejectedValueOnce(new Error('Caption upload failed'));

  expect(await rejectionMessage(saveVideo(slot, original, 'WEBVTT\n\nnew'))).toBe(
    'Caption upload failed',
  );
  expect(await getVideo(slot)).toEqual(current);
  expect([...objects.keys()]).toEqual(keys);
});

test('new and current legacy media URLs require access for full, partial and caption reads', async () => {
  await saveVideo(slot, original, 'WEBVTT\n\ncaptions');
  const video = (await getVideo(slot))!;
  const source = `?v=access-${storageKeyVersion(video.key)}`;
  const captions = `?legenda=1&v=access-${storageKeyVersion(video.captionsKey!)}`;

  const partial = await request(source, { Range: 'bytes=-2' });
  expect(partial.status).toBe(206);
  expect(partial.headers.get('content-range')).toBe(`bytes 11-12/${original.length}`);
  expect(partial.headers.get('cache-control')).toBe(PRIVATE_MEDIA_CACHE);
  expect(await partial.text()).toBe('0X');

  const full = await request(`?v=${video.updatedAt.getTime()}`, {
    Range: 'bytes=0-0',
    'If-Range': '"another-version"',
  });
  expect(full.status).toBe(200);
  expect(await full.text()).toBe(original.toString());

  const track = await request(captions);
  expect(track.status).toBe(200);
  expect(track.headers.get('cache-control')).toBe(PRIVATE_MEDIA_CACHE);
  expect(await track.text()).toBe('WEBVTT\n\ncaptions');

  const unsatisfiable = await request(source, { Range: `bytes=${original.length}-` });
  expect(unsatisfiable.status).toBe(416);
  expect(unsatisfiable.headers.get('content-range')).toBe(`bytes */${original.length}`);
  expect(stream).toHaveBeenCalledTimes(3);
  await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, userId));
  expect((await request(source)).status).toBe(404);
  expect((await request(captions)).status).toBe(404);
  expect(stream).toHaveBeenCalledTimes(3);
  await db.insert(manualProductGrants).values({ userId, product: 'loja-pronta' });
  await saveVideo(slot, original);
  expect((await request(source)).status).toBe(404);
  expect((await request(captions)).status).toBe(200);
});

test('storage faults cancel oversized captions and inconsistent video ranges', async () => {
  await saveVideo(slot, original, 'WEBVTT\n\ncaptions');
  const cancel = mock(() => {});
  const stored = (): StoredStream => ({
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(CAPTIONS_MAX_BYTES + 1));
      },
      cancel,
    }),
    length: undefined,
    contentRange: undefined,
    contentType: undefined,
  });
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    stream.mockResolvedValueOnce(stored());
    const captions = await request('?legenda=1');
    expect(captions.status).toBe(503);
    expect(captions.headers.get('cache-control')).toBe(PRIVATE_MEDIA_CACHE);
    stream.mockResolvedValueOnce(stored());
    expect((await request('', { Range: 'bytes=0-0' })).status).toBe(503);
    expect(cancel).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
  }
});

test('an opened video range can finish after the storage opening deadline', async () => {
  await saveVideo(slot, original);
  const deadline = new AbortController();
  const timeout = spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
  const transfer = Promise.withResolvers<void>();
  stream.mockImplementationOnce(async (_key, _range, signal) => ({
    body: new ReadableStream<Uint8Array>({
      async pull(controller) {
        await transfer.promise;
        signal?.throwIfAborted();
        controller.enqueue(original.subarray(0, 2));
        controller.close();
      },
    }),
    length: 2,
    contentRange: `bytes 0-1/${original.length}`,
    contentType: undefined,
  }));

  try {
    const response = await request('', { Range: 'bytes=0-1' });
    expect(response.status).toBe(206);
    expect(timeout).toHaveBeenCalledWith(15_000);
    deadline.abort();
    transfer.resolve();
    expect(stream.mock.calls[0]?.[2]?.aborted).toBe(false);
    expect(await response.text()).toBe('00');
  } finally {
    timeout.mockRestore();
    transfer.resolve();
  }
});

test('private video delivery cancels the open body when live access or publication changes', async () => {
  await saveVideo(slot, original, 'WEBVTT\n\ncaptions');
  const cancel = mock(() => {});
  const body = () => ({
    body: new ReadableStream<Uint8Array>({ cancel }),
    length: original.length,
    contentRange: undefined,
    contentType: undefined,
  });
  stream.mockImplementationOnce(async () => {
    await db.update(user).set({ banned: true }).where(eq(user.id, userId));
    return body();
  });
  expect((await request()).status).toBe(404);

  await db.update(user).set({ banned: false }).where(eq(user.id, userId));
  stream.mockImplementationOnce(async () => {
    await db
      .update(session)
      .set({
        impersonatedBy: 'staff-fixture',
        createdAt: sql`statement_timestamp() at time zone 'UTC' - interval '1 hour'`,
      })
      .where(eq(session.id, sessionId));
    return body();
  });
  expect((await request()).status).toBe(404);

  await db.update(session).set({ impersonatedBy: null }).where(eq(session.id, sessionId));
  stream.mockImplementationOnce(async () => {
    await saveVideo(slot, original, 'WEBVTT\n\nreplacement');
    return body();
  });
  expect((await request()).status).toBe(404);
  expect(cancel).toHaveBeenCalledTimes(3);
});

test('captions recheck the session after the body has been read', async () => {
  await saveVideo(slot, original, 'WEBVTT\n\ncaptions');
  const bytes = Buffer.from('WEBVTT\n\ncaptions');
  stream.mockImplementationOnce(async () => ({
    body: new ReadableStream({
      async pull(controller) {
        await db.delete(session).where(eq(session.id, sessionId));
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    length: bytes.length,
    contentRange: undefined,
    contentType: undefined,
  }));

  const response = await request('?legenda=1');
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe(PRIVATE_MEDIA_CACHE);
  expect(stream).toHaveBeenCalledTimes(1);
});

test('video streaming enforces the segment length even when storage omits it', async () => {
  await saveVideo(slot, original);
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    for (const segment of ['00', '0', '000']) {
      stream.mockResolvedValueOnce({
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(Buffer.from(segment));
            controller.close();
          },
        }),
        length: undefined,
        contentRange: `bytes 0-1/${original.length}`,
        contentType: undefined,
      });

      const response = await request('', { Range: 'bytes=0-1' });
      expect(response.status).toBe(206);
      expect(response.headers.get('content-length')).toBe('2');
      if (segment.length === 2) {
        expect(await response.text()).toBe('00');
      } else {
        expect(await rejectionMessage(response.arrayBuffer())).toContain(
          'Unexpected video body length',
        );
      }
    }
  } finally {
    log.mockRestore();
  }
});
