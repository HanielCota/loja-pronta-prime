import { afterAll, expect, mock, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { communityPhotoKey } from '@/features/community/photo';
import { db } from '@/server/db';
import { communityPosts, user } from '@/server/db/schema';

const id = randomUUID();
const files = new Map<string, Uint8Array>();
mock.module('@/features/community/server/access', () => ({
  requireCommunityAccess: async () => ({ session: { user: { id } } }),
}));
mock.module('@/features/staff/server/impersonation', () => ({
  runAsStudent: (_name: string, run: () => unknown) => run(),
}));
mock.module('@/server/auth/rate-limit', () => ({ consumeAttempt: async () => true }));
mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('@/server/storage', () => ({
  storage: () => ({
    put: async (key: string, bytes: Uint8Array) => files.set(key, bytes),
    remove: async (key: string) => files.delete(key),
  }),
}));
const { publishCommunityPost } = await import('@/features/community/server/actions');

afterAll(async () => {
  await db.delete(user).where(eq(user.id, id));
  await db.$client.end();
});

test('a lost insert acknowledgement and a retry keep exactly the original post and photo', async () => {
  await db.insert(user).values({ id, name: 'Aluna', email: id + '@example.invalid' });
  const submissionId = randomUUID();
  const form = new FormData();
  form.set('submissionId', submissionId);
  form.set('body', 'Minha primeira loja');
  form.set('photo', Bun.file('public/brand/mascote.png'), 'test.png');
  const state = { submissionId, body: '' };
  const pool = db.$client;
  const original = pool.query.bind(pool);
  let interrupted = false;
  const hook = spyOn(pool, 'query').mockImplementation((async (
    query: { text: string },
    params: unknown[],
  ) => {
    const result = await original(query, params);
    if (query.text?.includes('insert into "community_posts"')) {
      interrupted = true;
      throw new Error('lost acknowledgement');
    }
    return result;
  }) as typeof pool.query);
  try {
    expect((await publishCommunityPost(state, form)).published).toBe(true);
    expect(interrupted).toBe(true);
  } finally {
    hook.mockRestore();
  }
  expect((await publishCommunityPost(state, form)).published).toBe(true);
  const rows = await db.select().from(communityPosts).where(eq(communityPosts.authorId, id));
  expect(rows).toHaveLength(1);
  expect(files.size).toBe(1);
  const bytes = files.get(communityPhotoKey(id, rows[0]!.photoId!));
  expect(bytes).toBeDefined();
  const image = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  expect(rows[0]).toMatchObject({ photoWidth: image.info.width, photoHeight: image.info.height });
  form.delete('photo');
  expect((await publishCommunityPost(state, form)).published).toBeUndefined();
  expect(files.size).toBe(1);
});
