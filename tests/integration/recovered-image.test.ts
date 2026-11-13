import { afterAll, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import type { StoredStream } from '@/server/storage';
import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { fixtureImage, seedRecoveredCatalog } from '../support/recovered-catalog';

const pool = db.$client;
const userId = randomUUID();
const sessionId = randomUUID();
let fixture: Awaited<ReturnType<typeof seedRecoveredCatalog>>;
const stream = mock(async (_key: string): Promise<StoredStream | null> => null);
mock.module('@/server/storage', () => ({ storage: () => ({ stream }) }));
mock.module('@/features/auth/server/session', () => ({
  getActiveSession: async () => ({ user: { id: userId }, session: { id: sessionId } }),
  needsFirstPassword: () => false,
}));

const { GET } =
  await import('@/app/(member)/loja-pronta/(painel)/produtos/recovered/[id]/images/[index]/route');
const { readStorageObject } = await import('@/server/storage/read-object');

function preview(index = '0') {
  const id = fixture.ids[0]!;
  return GET(new Request(`http://localhost/loja-pronta/produtos/recovered/${id}/images/${index}`), {
    params: Promise.resolve({ id, index }),
  });
}

function storedImage(body: ReadableStream<Uint8Array>, length?: number): StoredStream {
  return { body, length, contentRange: undefined, contentType: undefined };
}

function completeBody(bytes: Uint8Array<ArrayBuffer>) {
  return new Response(bytes).body!;
}

beforeAll(async () => {
  await pool.query(
    'insert into "user"(id,name,email,must_change_password) values ($1,$1,$2,false)',
    [userId, `${userId}@example.invalid`],
  );
  await pool.query(
    `insert into session (id,user_id,token,expires_at,updated_at)
     values ($1,$2,$1,now() + interval '1 hour',now())`,
    [sessionId, userId],
  );
  await pool.query("insert into student_products (user_id,product) values ($1,'loja-pronta')", [
    userId,
  ]);
  await pool.query(
    "insert into manual_product_grants (user_id,product) values ($1,'loja-pronta')",
    [userId],
  );
  fixture = await seedRecoveredCatalog(pool, userId, 1);
});

afterAll(async () => {
  try {
    await pool.query('delete from "user" where id=$1', [userId]);
    if (fixture) {
      await pool.query('delete from legacy_store_products where id=any($1::uuid[])', [fixture.ids]);
      await pool.query('delete from legacy_stores where id=$1', [fixture.storeId]);
      await pool.query('delete from legacy_customers where id=$1', [fixture.customerId]);
    }
  } finally {
    await pool.end();
  }
});

test('recovered image checks size and hash before serving a private response', async () => {
  stream.mockClear();
  stream.mockResolvedValueOnce(storedImage(completeBody(new Uint8Array(fixtureImage))));
  const valid = await preview();
  expect(valid.status).toBe(200);
  expect(valid.headers.get('Content-Type')).toBe('image/png');
  expect(valid.headers.get('Cache-Control')).toBe(PRIVATE_MEDIA_CACHE);
  expect(valid.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
  expect(Buffer.from(await valid.arrayBuffer())).toEqual(fixtureImage);

  stream.mockResolvedValueOnce(storedImage(completeBody(new Uint8Array(fixtureImage.length))));
  const corrupt = await preview();
  expect(corrupt.status).toBe(404);
  expect(corrupt.headers.get('Cache-Control')).toBe(PRIVATE_MEDIA_CACHE);

  const cancel = mock(() => {});
  const excess = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(fixtureImage.length + 1));
    },
    cancel,
  });
  stream.mockResolvedValueOnce(storedImage(excess));
  const oversized = await preview();
  expect(oversized.status).toBe(503);
  expect(oversized.headers.get('Cache-Control')).toBe(PRIVATE_MEDIA_CACHE);
  expect(cancel).toHaveBeenCalledTimes(1);

  expect((await preview('NaN')).status).toBe(404);
  expect((await preview('999')).status).toBe(404);
  expect(stream).toHaveBeenCalledTimes(3);
});

test('recovered image times out waiting for storage and cancels a late body', async () => {
  const deadline = new AbortController();
  const timeout = spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
  const opening = Promise.withResolvers<StoredStream>();
  const started = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  stream.mockImplementationOnce(() => {
    started.resolve();
    return opening.promise;
  });

  try {
    const response = preview();
    await started.promise;
    deadline.abort(new DOMException('Storage deadline exceeded', 'TimeoutError'));
    const unavailable = await response;
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('Cache-Control')).toBe(PRIVATE_MEDIA_CACHE);
    expect(timeout).toHaveBeenCalledWith(15_000);
  } finally {
    timeout.mockRestore();
    opening.resolve(
      storedImage(
        new ReadableStream<Uint8Array>({
          cancel() {
            cancelled.resolve();
          },
        }),
      ),
    );
  }

  await cancelled.promise;
});

test('an already aborted object read does not open storage', async () => {
  stream.mockClear();
  const reason = new Error('Request cancelled');
  const result = await readStorageObject('test/image', 100, AbortSignal.abort(reason)).catch(
    (error: unknown) => error,
  );
  expect(result).toBe(reason);
  expect(stream).not.toHaveBeenCalled();
});

test.each([0, -1, 1.5, NaN, Infinity])(
  'an invalid object size limit of %s does not open storage',
  async (limit) => {
    stream.mockClear();
    const result = await readStorageObject('test/image', limit).catch((error: unknown) => error);
    expect(result).toBeInstanceOf(RangeError);
    expect(stream).not.toHaveBeenCalled();
  },
);

test('recovered image rejects a session revoked while storage is reading', async () => {
  stream.mockClear();
  stream.mockResolvedValueOnce(
    storedImage(
      new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            await pool.query('delete from session where id=$1', [sessionId]);
            controller.enqueue(fixtureImage);
            controller.close();
          },
        },
        { highWaterMark: 0 },
      ),
      fixtureImage.length,
    ),
  );

  const revoked = await preview();
  expect(revoked.status).toBe(404);
  expect(revoked.headers.get('Cache-Control')).toBe(PRIVATE_MEDIA_CACHE);
  expect((await preview()).status).toBe(404);
  expect(stream).toHaveBeenCalledTimes(1);
});
