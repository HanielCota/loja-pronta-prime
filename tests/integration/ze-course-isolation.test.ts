import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import * as s from '@/server/db/schema';
import { importZeCourse } from '@/features/ze-mauro/server/import-course';
import { initialZeCourse } from '@/features/ze-mauro/course';
import { rejectionMessage } from '../support/rejection';

const [zeId, priId, dualId, manualZeId] = Array.from({ length: 4 }, () => randomUUID());
const adminId = randomUUID();
const entitledAdminId = randomUUID();
const sessionIds = new Map<string, string>();
let currentId = zeId!;
let sessionStatus = 'active';
let needsPassword = false;
const priTrackId = randomUUID();
const priStageId = randomUUID();
const priModuleId = randomUUID();
const priLessonId = randomUUID();
const priMaterialId = randomUUID();
const zeCode = randomUUID();
const priCode = randomUUID();
let zeTrackId = '';
let zeLessonId = '';
let zeMaterialId = '';

const session = () => ({
  user: {
    id: currentId,
    name: 'Course isolation',
    email: `${currentId}@example.invalid`,
    role: [adminId, entitledAdminId].includes(currentId) ? 'user,admin' : 'user',
    mustChangePassword: false,
    // Quem tem sessão já confirmou o e-mail (o login exige); as guardas da equipe conferem.
    emailVerified: true,
  },
  session: { id: sessionIds.get(currentId), createdAt: new Date() },
});
mock.module('@/features/auth/server/session', () => ({
  // Sem visita da equipe ("Entrar como aluna"): a sessão é da própria pessoa.
  getVisit: async () => null,
  invalidateSessionRead: async () => {},
  getSessionState: async () => ({ status: sessionStatus, session: session() }),
  getActiveSession: async () => session(),
  needsFirstPassword: () => needsPassword,
}));
mock.module('next/server', () => ({ after: () => {} }));
mock.module('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  unstable_rethrow: (error: unknown) => {
    throw error;
  },
}));
mock.module('next/cache', () => ({
  refresh: () => {},
  unstable_cache: (read: unknown) => read,
  revalidatePath: () => {},
  revalidateTag: () => {},
}));
const stream = mock(
  async (_key: string): Promise<{ body: ReadableStream<Uint8Array>; length: number }> => ({
    body: new Blob(['Authorized material']).stream(),
    length: 19,
  }),
);
mock.module('@/server/storage', () => ({ storage: () => ({ stream }) }));

const { requireProduct, requireProductAction } = await import('@/features/products/server/access');
const { getZeCourse, getZeLesson } = await import('@/features/ze-mauro/server/catalog');
const { setZeLessonCompletion } = await import('@/features/ze-mauro/server/actions');
const { getStudentExperience } = await import('@/features/sll/server/experience');
const { getSllPublishedTracks } = await import('@/features/sll/server/catalog');
const { getPublishedSllTrack } = await import('@/features/sll/server/published-track');
const { setSllLessonCompletion } = await import('@/features/sll/server/progress-actions');
const { GET: material } = await import('@/app/api/sll/material/[blockId]/route');

beforeAll(async () => {
  for (const id of [zeId!, priId!, dualId!, manualZeId!]) {
    await db.insert(s.user).values({
      id,
      name: 'Course isolation',
      email: `${id}@example.invalid`,
      mustChangePassword: false,
    });
    await db.insert(s.studentProducts).values({ userId: id, product: 'sll' });
  }
  await db.insert(s.manualProductGrants).values([
    { userId: priId!, product: 'sll' },
    { userId: manualZeId!, product: 'sll' },
  ]);
  await db
    .insert(s.studentExperiences)
    .values({ userId: manualZeId!, expert: 'ze', manualExpert: 'ze' });
  for (const id of [adminId, entitledAdminId]) {
    await db.insert(s.user).values({
      id,
      name: 'Administrator preview',
      email: `${id}@example.invalid`,
      role: 'admin',
      mustChangePassword: false,
    });
  }
  await db.insert(s.studentProducts).values({ userId: entitledAdminId, product: 'sll' });
  await db.insert(s.manualProductGrants).values({ userId: entitledAdminId, product: 'sll' });
  await db.insert(s.studentExperiences).values({
    userId: entitledAdminId,
    expert: 'ze',
    manualExpert: 'ze',
  });
  for (const id of [zeId!, priId!, dualId!, manualZeId!, adminId, entitledAdminId]) {
    const sessionId = randomUUID();
    sessionIds.set(id, sessionId);
    await db.insert(s.session).values({
      id: sessionId,
      userId: id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
      updatedAt: new Date(),
    });
  }

  await db.insert(s.hotmartProductMappings).values([
    { productUcode: zeCode, access: 'sll', expert: 'ze', primary: false },
    { productUcode: priCode, access: 'sll', expert: 'pri', primary: false },
  ]);
  for (const [id, code, expert] of [
    [zeId, zeCode, 'ze'],
    [dualId, zeCode, 'ze'],
    [dualId, priCode, 'pri'],
  ] as const) {
    await db.insert(s.hotmartPurchases).values({
      transaction: randomUUID(),
      buyerEmail: `${id}@example.invalid`,
      userId: id!,
      productUcode: code,
      expert,
      active: true,
      purchasedAt: new Date(Date.now() - 1000),
      expiresAt: new Date(Date.now() + 86400000),
      lastEventAt: new Date(),
    });
  }
  await db.insert(s.learningTracks).values({
    id: priTrackId,
    slug: `pri-${priTrackId}`,
    title: 'Pri private course',
    kind: 'complementary_course',
    status: 'published',
  });
  await db.insert(s.learningStages).values({
    id: priStageId,
    trackId: priTrackId,
    slug: 'stage',
    title: 'Stage',
    status: 'published',
  });
  await db.insert(s.learningModules).values({
    id: priModuleId,
    stageId: priStageId,
    slug: 'module',
    title: 'Module',
    status: 'published',
  });
  await db.insert(s.learningLessons).values({
    id: priLessonId,
    moduleId: priModuleId,
    slug: 'lesson',
    title: 'Pri private lesson',
    status: 'published',
  });
  await db.insert(s.learningContentBlocks).values({
    id: priMaterialId,
    lessonId: priLessonId,
    kind: 'file',
    data: {
      storageKey: 'private/pri.pdf',
      fileName: 'pri.pdf',
      contentType: 'application/pdf',
      size: 19,
    },
  });
});

afterAll(async () => {
  await db
    .delete(s.learningTracks)
    .where(inArray(s.learningTracks.id, [priTrackId, ...(zeTrackId ? [zeTrackId] : [])]));
  await db
    .delete(s.hotmartPurchases)
    .where(inArray(s.hotmartPurchases.productUcode, [zeCode, priCode]));
  await db
    .delete(s.hotmartProductMappings)
    .where(inArray(s.hotmartProductMappings.productUcode, [zeCode, priCode]));
  await db
    .delete(s.user)
    .where(inArray(s.user.id, [zeId!, priId!, dualId!, manualZeId!, adminId, entitledAdminId]));
  await db.$client.end();
});

test('Zé course import is atomic, repeatable and preserves administrator edits', async () => {
  expect(await importZeCourse(db.$client, undefined, true)).toEqual({
    tracks: 1,
    lessons: 89,
    videos: 74,
    pending: 15,
  });
  expect(
    await db.query.learningTracks.findFirst({ where: eq(s.learningTracks.slug, 'ze-mauro') }),
  ).toBeUndefined();
  // Production already has the first catalog; later stages must arrive without touching it.
  const firstCatalog = { ...initialZeCourse(), stages: initialZeCourse().stages.slice(0, 1) };
  expect(await importZeCourse(db.$client, firstCatalog)).toEqual({
    tracks: 1,
    lessons: 65,
    videos: 57,
    pending: 8,
  });
  const { course } = await getZeCourse();
  zeTrackId = course!.id;
  zeLessonId = course!.stages[0]!.modules[0]!.lessons[0]!.id;
  expect(course!.expert).toBe('ze');
  await db
    .update(s.learningLessons)
    .set({ title: 'Edited lesson' })
    .where(eq(s.learningLessons.id, zeLessonId));
  expect(await importZeCourse(db.$client)).toEqual({
    tracks: 0,
    lessons: 24,
    videos: 17,
    pending: 7,
  });
  expect(await importZeCourse(db.$client)).toEqual({
    tracks: 0,
    lessons: 0,
    videos: 0,
    pending: 0,
  });
  expect(
    (await db.query.learningLessons.findFirst({ where: eq(s.learningLessons.id, zeLessonId) }))!
      .title,
  ).toBe('Edited lesson');
  const links = await db
    .select({ data: s.learningContentBlocks.data })
    .from(s.learningContentBlocks)
    .innerJoin(s.learningLessons, eq(s.learningLessons.id, s.learningContentBlocks.lessonId))
    .innerJoin(s.learningModules, eq(s.learningModules.id, s.learningLessons.moduleId))
    .innerJoin(s.learningStages, eq(s.learningStages.id, s.learningModules.stageId))
    .where(and(eq(s.learningStages.trackId, zeTrackId), eq(s.learningContentBlocks.kind, 'link')));
  expect(links).toHaveLength(4);
  const [file] = await db
    .insert(s.learningContentBlocks)
    .values({
      lessonId: zeLessonId,
      kind: 'file',
      data: {
        storageKey: 'private/ze.pdf',
        fileName: 'ze.pdf',
        contentType: 'application/pdf',
        size: 19,
      },
    })
    .returning({ id: s.learningContentBlocks.id });
  zeMaterialId = file!.id;
});

test('Zé course pages, actions and catalogs enforce both directions of isolation', async () => {
  currentId = zeId!;
  expect((await getStudentExperience(currentId)).allowed).toEqual(['ze']);
  expect(await rejectionMessage(requireProduct('sll'))).toContain('redirect:/ze-mauro');
  expect(await rejectionMessage(requireProductAction('sll'))).toContain('redirect:/');
  expect((await getZeCourse()).course?.id).toBe(zeTrackId);
  currentId = priId!;
  expect(await rejectionMessage(getZeCourse())).toContain('redirect:/sll');
  expect(await rejectionMessage(requireProductAction('sll', 'ze'))).toContain('redirect:/');
  expect((await getSllPublishedTracks()).map((track) => track.id)).not.toContain(zeTrackId);
  expect(await getPublishedSllTrack(zeTrackId)).toBeUndefined();
  currentId = dualId!;
  await requireProduct('sll');
  await requireProduct('sll', '/ze-mauro', 'ze');
  currentId = manualZeId!;
  expect((await getStudentExperience(currentId)).allowed).toEqual(['ze']);
  expect(await rejectionMessage(requireProduct('sll'))).toContain('redirect:/ze-mauro');
});

test('Zé course completion rejects foreign lessons and keeps progress private', async () => {
  currentId = zeId!;
  const form = new FormData();
  form.set('lessonId', priLessonId);
  form.set('completed', 'true');
  expect(await rejectionMessage(setZeLessonCompletion(form))).toContain(
    'redirect:/ze-mauro?resultado=invalid',
  );
  form.set('lessonId', zeLessonId);
  expect(await rejectionMessage(setZeLessonCompletion(form))).toContain(
    `redirect:/ze-mauro/aula/${zeLessonId}?resultado=saved`,
  );
  expect((await getZeCourse()).completed.has(zeLessonId)).toBe(true);
  const [first] = await db
    .select()
    .from(s.learningLessonProgress)
    .where(eq(s.learningLessonProgress.userId, currentId));
  expect(await rejectionMessage(setZeLessonCompletion(form))).toContain('resultado=saved');
  const [repeated] = await db
    .select()
    .from(s.learningLessonProgress)
    .where(eq(s.learningLessonProgress.userId, currentId));
  expect(repeated?.completedAt).toEqual(first?.completedAt);
  currentId = dualId!;
  expect((await getZeCourse()).completed.has(zeLessonId)).toBe(false);
  expect((await setSllLessonCompletion(zeTrackId, zeLessonId, true)).saved).toBe(false);
  currentId = zeId!;
  form.set('completed', 'false');
  expect(await rejectionMessage(setZeLessonCompletion(form))).toContain('resultado=saved');
  expect((await getZeCourse()).completed.has(zeLessonId)).toBe(false);
});

test('Zé completion checks live publication and session state before writing', async () => {
  currentId = zeId!;
  const form = new FormData();
  form.set('lessonId', zeLessonId);
  form.set('completed', 'true');
  await db
    .update(s.learningLessons)
    .set({ archivedAt: new Date() })
    .where(eq(s.learningLessons.id, zeLessonId));
  try {
    expect(await rejectionMessage(setZeLessonCompletion(form))).toContain('resultado=invalid');
  } finally {
    await db
      .update(s.learningLessons)
      .set({ archivedAt: null })
      .where(eq(s.learningLessons.id, zeLessonId));
  }

  const sessionId = sessionIds.get(currentId)!;
  await db.update(s.session).set({ expiresAt: new Date() }).where(eq(s.session.id, sessionId));
  try {
    expect(await rejectionMessage(setZeLessonCompletion(form))).toContain('resultado=invalid');
    const [progress] = await db
      .select()
      .from(s.learningLessonProgress)
      .where(eq(s.learningLessonProgress.userId, currentId));
    expect(progress?.completedAt).toBeNull();
  } finally {
    await db
      .update(s.session)
      .set({ expiresAt: new Date(Date.now() + 60_000) })
      .where(eq(s.session.id, sessionId));
  }
});

test('administrator preview needs an active account but no student entitlement', async () => {
  currentId = adminId;
  const preview = await getZeCourse();
  expect(preview.preview).toBe(true);
  expect(preview.course?.id).toBe(zeTrackId);
  expect(preview.hasPri).toBe(false);
  expect(preview.products).toEqual([]);
  expect(preview.completed.size).toBe(0);
  expect(await rejectionMessage(requireProductAction('sll', 'ze'))).toContain('redirect:/');
  expect(
    await db.query.studentProducts.findMany({ where: eq(s.studentProducts.userId, adminId) }),
  ).toEqual([]);
  try {
    sessionStatus = 'none';
    expect(await rejectionMessage(getZeCourse())).toContain('redirect:/entrar?next=%2Fze-mauro');
    sessionStatus = 'banned';
    expect(await rejectionMessage(getZeCourse())).toContain(
      'redirect:/entrar?motivo=conta-desativada',
    );
    sessionStatus = 'active';
    needsPassword = true;
    expect(await rejectionMessage(getZeCourse())).toContain(
      'redirect:/primeiro-acesso?next=%2Fze-mauro',
    );
  } finally {
    sessionStatus = 'active';
    needsPassword = false;
  }
});

test('administrator preview hides progress and rejects completion even with a Ze entitlement', async () => {
  currentId = entitledAdminId;
  await db.insert(s.learningLessonProgress).values({
    userId: currentId,
    lessonId: zeLessonId,
    completedAt: new Date(),
  });
  expect((await getZeCourse()).completed.size).toBe(0);
  const form = new FormData();
  form.set('lessonId', zeLessonId);
  form.set('completed', 'false');
  expect(await rejectionMessage(setZeLessonCompletion(form))).toContain('redirect:/ze-mauro');
  expect(
    (
      await db.query.learningLessonProgress.findFirst({
        where: eq(s.learningLessonProgress.userId, currentId),
      })
    )?.completedAt,
  ).not.toBeNull();
  expect(
    await db.query.learningTrackProgress.findMany({
      where: eq(s.learningTrackProgress.userId, currentId),
    }),
  ).toEqual([]);
});

test('Zé course materials reject cross-course downloads before reaching storage', async () => {
  const request = new Request('http://localhost/api/sll/material/test');
  currentId = zeId!;
  expect(
    (await material(request, { params: Promise.resolve({ blockId: priMaterialId }) })).status,
  ).toBe(404);
  expect(
    (await material(request, { params: Promise.resolve({ blockId: zeMaterialId }) })).status,
  ).toBe(200);
  currentId = priId!;
  expect(
    (await material(request, { params: Promise.resolve({ blockId: zeMaterialId }) })).status,
  ).toBe(404);
  expect(
    (await material(request, { params: Promise.resolve({ blockId: priMaterialId }) })).status,
  ).toBe(200);
});

test('published media returns a private retry response if opening storage fails', async () => {
  currentId = zeId!;
  stream.mockRejectedValueOnce(new Error('Private storage diagnostic'));
  const response = await material(new Request('http://localhost/api/sll/material/test'), {
    params: Promise.resolve({ blockId: zeMaterialId }),
  });
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).toBe(
    'Este material não está disponível. Tente novamente mais tarde.',
  );
});

test('published media rejects stale versions and rechecks authorization before storage', async () => {
  const id = randomUUID();
  const storageKey = 'private/illustration.webp';
  await db.insert(s.learningContentBlocks).values({
    id,
    lessonId: zeLessonId,
    kind: 'image',
    data: { storageKey, contentType: 'image/webp', size: 19, alt: 'An example' },
  });
  const request = (version: string) =>
    material(new Request(`http://localhost/api/sll/material/${id}?v=${version}`), {
      params: Promise.resolve({ blockId: id }),
    });
  currentId = zeId!;
  try {
    const previousCalls = stream.mock.calls.length;
    expect((await request('old.webp')).status).toBe(404);
    expect(stream).toHaveBeenCalledTimes(previousCalls);
    const allowed = await request('access-illustration.webp');
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('cache-control')).toBe('private, no-store');
    expect(allowed.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await allowed.text()).toBe('Authorized material');
    expect(stream.mock.calls.at(-1)?.[0]).toBe(storageKey);

    currentId = priId!;
    const denied = await request('access-illustration.webp');
    expect(denied.status).toBe(404);
    expect(denied.headers.get('cache-control')).toBe('no-store');
    expect(stream).toHaveBeenCalledTimes(previousCalls + 1);
  } finally {
    await db.delete(s.learningContentBlocks).where(eq(s.learningContentBlocks.id, id));
  }
});

test.each(['file replaced', 'session revoked'] as const)(
  'published lesson material cancels the opened stream if %s',
  async (scenario) => {
    const id = randomUUID();
    currentId = zeId!;
    const sessionId = sessionIds.get(currentId)!;
    const data = { storageKey: 'private/original.webp', contentType: 'image/webp', alt: 'Fixture' };
    await db
      .insert(s.learningContentBlocks)
      .values({ id, lessonId: zeLessonId, kind: 'image', data });
    let canceled = false;
    stream.mockImplementationOnce(async () => {
      if (scenario === 'file replaced') {
        await db
          .update(s.learningContentBlocks)
          .set({ data: { ...data, storageKey: 'private/new.webp' } })
          .where(eq(s.learningContentBlocks.id, id));
      } else {
        await db
          .update(s.session)
          .set({ expiresAt: new Date() })
          .where(eq(s.session.id, sessionId));
      }

      return {
        body: new ReadableStream({
          cancel() {
            canceled = true;
          },
        }),
        length: 19,
      };
    });
    try {
      const response = await material(new Request(`http://localhost/api/sll/material/${id}`), {
        params: Promise.resolve({ blockId: id }),
      });
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('');
      expect(canceled).toBe(true);
    } finally {
      await db.delete(s.learningContentBlocks).where(eq(s.learningContentBlocks.id, id));
      await db
        .update(s.session)
        .set({ expiresAt: new Date(Date.now() + 60_000) })
        .where(eq(s.session.id, sessionId));
    }
  },
);

test('legacy download metadata is served as a safe attachment', async () => {
  const id = randomUUID();
  await db.insert(s.learningContentBlocks).values({
    id,
    lessonId: zeLessonId,
    kind: 'file',
    data: {
      storageKey: 'private/legacy.pdf',
      fileName: "material'().pdf",
      contentType: 'invalid\r\nheader',
      size: 19,
    },
  });
  currentId = zeId!;
  try {
    const response = await material(new Request(`http://localhost/api/sll/material/${id}`), {
      params: Promise.resolve({ blockId: id }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''material%27%28%29.pdf",
    );
  } finally {
    await db.delete(s.learningContentBlocks).where(eq(s.learningContentBlocks.id, id));
  }
});

test('course navigation excludes lesson text while the authorized lesson loads its own content', async () => {
  currentId = zeId!;
  const textId = randomUUID();
  await db.insert(s.learningContentBlocks).values({
    id: textId,
    lessonId: zeLessonId,
    kind: 'text',
    position: 100,
    data: { text: 'Selected lesson content' },
  });
  try {
    const { course } = await getZeCourse();
    expect(
      course?.stages
        .flatMap((stage) =>
          stage.modules.flatMap((module) => module.lessons.flatMap((lesson) => lesson.blocks)),
        )
        .some((block) => block.kind === 'text'),
    ).toBe(false);
    const selected = await getZeLesson(zeLessonId);
    expect(selected.lesson?.blocks.find((block) => block.id === textId)?.data).toEqual({
      text: 'Selected lesson content',
    });
    expect((await getZeLesson(priLessonId)).lesson).toBeNull();
    currentId = priId!;
    expect(await rejectionMessage(getZeLesson(zeLessonId))).toContain('redirect:/sll');
  } finally {
    await db.delete(s.learningContentBlocks).where(eq(s.learningContentBlocks.id, textId));
  }
});
