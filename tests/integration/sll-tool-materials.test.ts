import { afterAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { TOOL_MATERIALS, TOOL_MATERIALS_RESOURCE_SLUG } from '@/features/sll/tools/catalog';
import { db } from '@/server/db';
import {
  learningResources,
  manualProductGrants,
  session,
  studentProducts,
  user,
} from '@/server/db/schema';
import type { StoredStream } from '@/server/storage';
import { rejectionMessage } from '../support/rejection';

const [guide] = TOOL_MATERIALS;
const objects = new Map<string, Uint8Array>();
const stream = mock(async (key: string): Promise<StoredStream | null> => {
  const bytes = objects.get(key);
  if (!bytes) {
    return null;
  }

  return {
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 16));
        controller.enqueue(bytes.subarray(16));
        controller.close();
      },
    }),
    length: bytes.byteLength,
    contentType: undefined,
    contentRange: undefined,
  };
});
const put = mock(async (key: string, bytes: Uint8Array) => {
  await Bun.sleep(10);
  objects.set(key, bytes);
});
const userId = randomUUID();
const sessionId = randomUUID();
// Fora do Next não há cache de dados: a lista de recursos é lida direto do banco.
mock.module('next/cache', () => ({
  unstable_cache: (read: (...args: unknown[]) => unknown) => read,
  revalidatePath: () => {},
  revalidateTag: () => {},
  updateTag: () => {},
}));
mock.module('@/server/storage', () => ({ storage: () => ({ stream, put }) }));
mock.module('@/features/auth/server/session', () => ({
  getSessionState: async () => ({
    status: 'active',
    session: { user: { id: userId }, session: { id: sessionId } },
  }),
  getActiveSession: async () => ({ user: { id: userId }, session: { id: sessionId } }),
  needsFirstPassword: () => false,
}));

const { publishToolMaterials } = await import('@/features/sll/tools/server/publish-materials');
const { GET } = await import('@/app/api/sll/ferramentas/material/[slug]/route');

beforeEach(() => {
  objects.clear();
  stream.mockClear();
  put.mockClear();
});

afterAll(async () => {
  await db
    .delete(learningResources)
    .where(eq(learningResources.slug, TOOL_MATERIALS_RESOURCE_SLUG));
  await db.delete(user).where(eq(user.id, userId));
  await db.$client.end();
});

test('concurrent startup publishers upload each missing file once and verify the saved bytes', async () => {
  await Promise.all([publishToolMaterials(db.$client), publishToolMaterials(db.$client)]);

  expect(put.mock.calls.map(([key]) => key)).toEqual(TOOL_MATERIALS.map((item) => item.storageKey));
  expect(stream).toHaveBeenCalledTimes(TOOL_MATERIALS.length * 3);
  for (const material of TOOL_MATERIALS) {
    expect(objects.get(material.storageKey)).toEqual(
      await readFile(`data/sll/tools/${material.fileName}`),
    );
  }
});

test('a same-length mismatch fails startup and the following attempt can obtain the lock', async () => {
  const bytes = await readFile(`data/sll/tools/${guide.fileName}`);
  objects.set(guide.storageKey, new Uint8Array(bytes.byteLength));

  expect(await rejectionMessage(publishToolMaterials(db.$client))).toContain(
    'does not match the release',
  );
  expect(put).not.toHaveBeenCalled();

  objects.set(guide.storageKey, bytes);
  await publishToolMaterials(db.$client);
  expect(put).toHaveBeenCalledTimes(1);
});

test('an oversized object without a length is canceled without uploading over it', async () => {
  const bytes = await readFile(`data/sll/tools/${guide.fileName}`);
  const cancel = mock(() => {});
  stream.mockResolvedValueOnce({
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    }),
    length: undefined,
    contentType: undefined,
    contentRange: undefined,
  });

  expect(await rejectionMessage(publishToolMaterials(db.$client))).toContain(
    'does not match the release',
  );
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(put).not.toHaveBeenCalled();
});

test('a stalled storage body is canceled at the verification deadline', async () => {
  const deadline = new AbortController();
  const timeout = spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
  const cancel = mock(() => {});
  let reportRead!: () => void;
  const reading = new Promise<void>((resolve) => {
    reportRead = resolve;
  });
  stream.mockResolvedValueOnce({
    body: new ReadableStream({ pull: reportRead, cancel }, { highWaterMark: 0 }),
    length: undefined,
    contentType: undefined,
    contentRange: undefined,
  });

  try {
    const publishing = publishToolMaterials(db.$client);
    await reading;
    deadline.abort(new DOMException('Verification deadline exceeded', 'TimeoutError'));

    expect(await rejectionMessage(publishing)).toContain('Verification deadline exceeded');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
  } finally {
    timeout.mockRestore();
  }
});

test('startup releases the publication lock when storage opening exceeds its deadline', async () => {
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
    const publishing = publishToolMaterials(db.$client);
    await started.promise;
    deadline.abort(new DOMException('Storage opening deadline exceeded', 'TimeoutError'));
    expect(await rejectionMessage(publishing)).toBe('Storage opening deadline exceeded');
    expect(put).not.toHaveBeenCalled();
    await publishToolMaterials(db.$client);
    expect(put).toHaveBeenCalledTimes(TOOL_MATERIALS.length);
  } finally {
    timeout.mockRestore();
    opening.resolve({
      body: new ReadableStream({
        cancel() {
          cancelled.resolve();
        },
      }),
      length: undefined,
      contentType: undefined,
      contentRange: undefined,
    });
  }

  await cancelled.promise;
});

test('a successful PUT with a missing readback fails startup', async () => {
  put.mockResolvedValueOnce(undefined);

  expect(await rejectionMessage(publishToolMaterials(db.$client))).toContain(
    'Uploaded SLL material is missing',
  );
  expect(put).toHaveBeenCalledTimes(1);
  expect(stream).toHaveBeenCalledTimes(2);
});

test('downloads check live publication and return a private response when storage fails', async () => {
  await db.insert(user).values({
    id: userId,
    name: 'Fixture',
    email: `${userId}@example.invalid`,
    mustChangePassword: false,
  });
  await db.insert(studentProducts).values({ userId, product: 'sll' });
  await db.insert(manualProductGrants).values({ userId, product: 'sll' });
  await db.insert(session).values({
    id: sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
    updatedAt: new Date(),
  });
  await db.insert(learningResources).values({
    slug: TOOL_MATERIALS_RESOURCE_SLUG,
    groupKey: 'test',
    groupTitle: 'Fixture',
    title: 'Fixture',
    description: 'Fixture',
    status: 'published',
    destination: '/sll/recursos/materiais',
  });
  const url = `http://localhost/api/sll/ferramentas/material/${guide.slug}`;
  const download = () => GET(new Request(url), { params: Promise.resolve({ slug: guide.slug }) });
  const bytes = await readFile(`data/sll/tools/${guide.fileName}`);
  objects.set(guide.storageKey, bytes);

  const response = await download();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('content-disposition')).toContain(guide.fileName);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes));

  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    stream.mockRejectedValueOnce(new Error('private provider details'));
    const unavailable = await download();
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('cache-control')).toBe('no-store');
    expect(await unavailable.text()).toBe(
      'Este material não está disponível. Tente novamente mais tarde.',
    );
    expect(log).toHaveBeenCalledWith('[sll] Could not open media.', {
      media: 'tool',
      material: guide.slug,
      kind: 'Error',
    });
  } finally {
    log.mockRestore();
  }

  let canceled = false;
  stream.mockImplementationOnce(async () => {
    await db
      .update(learningResources)
      .set({ archivedAt: new Date() })
      .where(eq(learningResources.slug, TOOL_MATERIALS_RESOURCE_SLUG));
    return {
      body: new ReadableStream({
        cancel() {
          canceled = true;
        },
      }),
      length: undefined,
      contentRange: undefined,
      contentType: undefined,
    };
  });
  expect((await download()).status).toBe(404);
  expect(canceled).toBe(true);

  const archived = await download();
  expect(archived.status).toBe(404);
  expect(archived.headers.get('cache-control')).toBe('no-store');
  expect(stream).toHaveBeenCalledTimes(3);

  // Acesso ao SLL tirado enquanto o arquivo abria: a segunda conferência, no banco, já recusa.
  await db
    .update(learningResources)
    .set({ archivedAt: null })
    .where(eq(learningResources.slug, TOOL_MATERIALS_RESOURCE_SLUG));
  let revokedCanceled = false;
  stream.mockImplementationOnce(async () => {
    await db.delete(studentProducts).where(eq(studentProducts.userId, userId));
    return {
      body: new ReadableStream({
        cancel() {
          revokedCanceled = true;
        },
      }),
      length: undefined,
      contentRange: undefined,
      contentType: undefined,
    };
  });
  expect((await download()).status).toBe(404);
  expect(revokedCanceled).toBe(true);
  expect(stream).toHaveBeenCalledTimes(4);
});
