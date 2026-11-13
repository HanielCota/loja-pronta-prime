import { afterAll, expect, mock, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { profilePhotoId, profilePhotoKey } from '@/features/auth/profile-photo';
import { needsFirstPassword } from '@/features/auth/first-password';
import * as authErrorReporting from '@/server/auth/report-error';
import { db } from '@/server/db';
import { logoStudio, session, user } from '@/server/db/schema';
import type { StoredStream } from '@/server/storage';

const id = randomUUID();
const sessionId = randomUUID();
const objects = new Map<string, Uint8Array>();
const put = mock(async (key: string, bytes: Uint8Array) => {
  objects.set(key, bytes);
});
const remove = mock(async (key: string) => {
  objects.delete(key);
});
const stream = mock(async (key: string): Promise<StoredStream | null> => {
  const bytes = objects.get(key);
  if (!bytes) {
    return null;
  }

  return {
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    length: bytes.length,
    contentType: undefined,
    contentRange: undefined,
  };
});
let accountImage: string | null = null;
let logoImage: string | null = null;
let active = true;
mock.module('@/server/storage', () => ({ storage: () => ({ put, remove, stream }) }));
mock.module('@/features/auth/server/session', () => ({
  getActiveSession: async () =>
    active
      ? {
          user: { id, image: accountImage, mustChangePassword: false },
          session: { id: sessionId },
        }
      : null,
  needsFirstPassword,
  forgetSessionForRequest: async () => {},
}));
mock.module('@/features/auth/server/profile-photo-image', () => ({
  normalizeProfilePhoto: async (bytes: Uint8Array) => bytes,
}));
mock.module('@/features/staff/server/impersonation', () => ({
  runAsStudent: (_name: string, run: () => unknown) => run(),
}));
mock.module('@/server/auth/rate-limit', () => ({ consumeAttempt: async () => true }));
mock.module('@/server/auth/report-error', () => ({
  ...authErrorReporting,
  reportAuthError: () => {},
}));
mock.module('next/cache', () => ({ refresh: () => {} }));
mock.module('@/features/brand/server/brand', () => ({
  getOwnBrandForImage: async () =>
    active ? { userId: id, brand: { logoImage, name: 'Loja A', updatedAt: null } } : null,
}));

const { updateProfilePhoto } = await import('@/features/auth/server/profile');
const { GET: photo } = await import('@/app/(member)/perfil/foto/[foto]/route');
const { GET: selected } = await import('@/app/(member)/loja-pronta/marca/logo.png/route');
const { GET: gallery } = await import('@/app/(member)/loja-pronta/marca/imagens/[imagem]/route');

afterAll(async () => {
  await db.delete(user).where(eq(user.id, id));
  await db.$client.end();
});

function photoForm(content: string) {
  const form = new FormData();
  form.set('photo', new File([content], 'photo.webp', { type: 'image/webp' }));
  return form;
}

async function readImage() {
  const [account] = await db.select({ image: user.image }).from(user).where(eq(user.id, id));
  return account?.image ?? null;
}

test('photo replacement preserves a committed image if acknowledgement is lost and rejects a revoked session', async () => {
  await db
    .insert(user)
    .values({ id, email: `${id}@example.invalid`, name: 'Fixture', mustChangePassword: false });
  await db.insert(session).values({
    id: sessionId,
    userId: id,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
  });
  expect(await updateProfilePhoto(undefined, photoForm('first'))).toMatchObject({ saved: true });
  const first = (await readImage())!;
  const transact = db.transaction.bind(db);
  const commit = spyOn(db, 'transaction').mockImplementationOnce(async (operation) => {
    await transact(operation);
    throw new Error('Connection closed after commit');
  });
  try {
    expect(await updateProfilePhoto(undefined, photoForm('second'))).toHaveProperty('error');
  } finally {
    commit.mockRestore();
  }

  accountImage = await readImage();
  const current = profilePhotoId(accountImage)!;
  const key = profilePhotoKey(id, current);
  expect(accountImage).not.toBe(first);
  expect(Buffer.from(objects.get(key)!).toString()).toBe('second');

  const url = `http://localhost/perfil/foto/${current}?v=access-${current}`;
  const response = await photo(new Request(url), { params: Promise.resolve({ foto: current }) });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  expect(await response.text()).toBe('second');

  await db.delete(session).where(eq(session.id, sessionId));
  const keys = [...objects.keys()];
  expect(await updateProfilePhoto(undefined, photoForm('third'))).toHaveProperty('error');
  expect(await readImage()).toBe(accountImage);
  expect([...objects.keys()]).toEqual(keys);
});

test('logo endpoints require owned references, reject stale versions and bound storage reads', async () => {
  const imageId = 'fixture-logo';
  const key = `logos/${id}/${imageId}.png`;
  objects.set(key, Buffer.from('png fixture'));
  const preview = () =>
    gallery(new Request('http://localhost/preview'), {
      params: Promise.resolve({ imagem: imageId }),
    });
  stream.mockClear();
  expect((await preview()).status).toBe(404);
  expect(stream).not.toHaveBeenCalled();

  await db.insert(logoStudio).values({ userId: id, logos: [{ key, uploaded: true }] });
  expect((await preview()).headers.get('cache-control')).toBe('private, no-store');
  logoImage = key;
  expect((await selected(new Request('http://localhost/logo.png?v=old'))).status).toBe(404);
  const attachment = await selected(
    new Request(`http://localhost/logo.png?v=access-${imageId}.png&baixar=1`),
  );
  expect(attachment.headers.get('content-disposition')).toBe(
    'attachment; filename="logo-loja-a.png"',
  );
  expect(await attachment.text()).toBe('png fixture');
  logoImage = `logos/someone-else/${imageId}.png`;
  expect((await selected(new Request('http://localhost/logo.png'))).status).toBe(404);

  const cancel = mock(() => {});
  stream.mockResolvedValueOnce({
    body: new ReadableStream({ cancel }),
    length: 8 * 1024 * 1024 + 1,
    contentType: undefined,
    contentRange: undefined,
  });
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await preview()).status).toBe(503);
    expect(cancel).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }

  active = false;
  try {
    expect((await preview()).status).toBe(404);
  } finally {
    active = true;
  }
});
