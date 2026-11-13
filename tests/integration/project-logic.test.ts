import { afterAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { eq } from 'drizzle-orm';
import * as schema from '@/server/db/schema';

const applicationName = `copy-test-${randomUUID()}`;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  application_name: applicationName,
});
const database = drizzle(pool, { schema });
const userId = randomUUID();
const sessionId = randomUUID();
const trackId = randomUUID();
const key = `test.${randomUUID()}`;
mock.module('@/server/db', () => ({ db: database }));
mock.module('@/features/admin/server/access', () => ({ requireAdmin: async () => ({}) }));
mock.module('next/cache', () => ({
  refresh: () => {},
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: (read: (...args: unknown[]) => unknown) => read,
}));
mock.module('next/navigation', () => ({
  unstable_rethrow: () => {},
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
mock.module('@/features/products/server/access', () => ({
  requireStudent: async () => ({ session: { user: { id: userId } }, products: ['sll'] }),
  requireProduct: async () => ({ session: { user: { id: userId } }, products: ['sll'] }),
  requireProductAction: async () => ({ userId, session: { session: { id: sessionId } } }),
  getStudentProducts: async () => ({ products: ['sll'] }),
}));
mock.module('@/features/auth/server/session', () => ({
  // Sem visita da equipe ("Entrar como aluna"): a sessão é da própria pessoa.
  getVisit: async () => null,
  invalidateSessionRead: async () => {},
  getSessionState: async () => ({
    status: 'active',
    session: { user: { id: userId, role: 'user' }, session: { id: sessionId } },
  }),
  needsFirstPassword: () => false,
}));
mock.module('@/server/storage', () => ({
  storage: () => ({
    stream: async () => ({
      body: new Blob(['Material de teste']).stream(),
      length: 17,
      contentType: undefined,
      contentRange: undefined,
    }),
  }),
}));
mock.module('@/features/sll/copy', () => ({
  SLL_COPY: { [key]: 'Padrão' },
  SLL_COPY_GROUPS: [{ fields: [{ key }] }],
}));
const { publishSllCopy, saveSllCopy } = await import('@/features/admin/server/copy-actions');

afterAll(async () => {
  await database.delete(schema.learningTracks).where(eq(schema.learningTracks.id, trackId));
  await database.delete(schema.user).where(eq(schema.user.id, userId));
  for (const table of ['learning_text_drafts', 'learning_text_history', 'learning_texts'])
    await pool.query(`delete from ${table} where key = $1`, [key]);
  await pool.end();
});

async function waitForLock(event: string, count = 1) {
  const deadline = Date.now() + 5_000;
  do {
    const { rows } = await pool.query(
      'select 1 from pg_stat_activity where application_name = $1 and wait_event = $2',
      [applicationName, event],
    );
    if (rows.length >= count) {
      return;
    }
    await Bun.sleep(20);
  } while (Date.now() < deadline);
  throw new Error(`A transação não aguardou o bloqueio ${event}.`);
}

test('publicar e salvar ao mesmo tempo preserva o novo rascunho', async () => {
  await pool.query('insert into learning_text_history (key, value) values ($1, $2)', [
    key,
    'Anterior',
  ]);
  await pool.query('insert into learning_text_drafts (key, value) values ($1, $2)', [
    key,
    'Rascunho A',
  ]);
  const blocker = await pool.connect();
  let publication: ReturnType<typeof publishSllCopy> | undefined;
  let saving: ReturnType<typeof saveSllCopy> | undefined;
  try {
    await blocker.query('begin');
    // Segura a publicação depois da leitura do rascunho, no ponto em que a perda acontecia.
    await blocker.query('select key from learning_text_history where key = $1 for update', [key]);
    const form = new FormData();
    form.set('groupIndex', '0');
    publication = publishSllCopy(form);
    await waitForLock('transactionid');
    form.set(key, 'Rascunho B');
    saving = saveSllCopy({ saved: false, message: '' }, form);
    await waitForLock('advisory');
    await blocker.query('commit');
    expect((await publication).saved).toBe(true);
    expect((await saving).saved).toBe(true);
    const live = await pool.query('select value from learning_texts where key = $1', [key]);
    const draft = await pool.query('select value from learning_text_drafts where key = $1', [key]);
    expect(live.rows[0]?.value).toBe('Rascunho A');
    expect(draft.rows[0]?.value).toBe('Rascunho B');
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await Promise.allSettled([publication, saving].filter(Boolean));
  }
}, 15_000);

test('as aulas da Biblioteca abrem com materiais e progresso sem concluir as etapas anteriores', async () => {
  const stages = [randomUUID(), randomUUID(), randomUUID()];
  const modules = [randomUUID(), randomUUID(), randomUUID()];
  const lessons = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const blocks = [randomUUID(), randomUUID()];
  await database.insert(schema.user).values({
    id: userId,
    name: 'Ana Teste',
    email: `${userId}@teste.com`,
    mustChangePassword: false,
  });
  await database.insert(schema.studentProducts).values({ userId, product: 'sll' });
  await database.insert(schema.manualProductGrants).values({ userId, product: 'sll' });
  await database.insert(schema.session).values({
    id: sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
    updatedAt: new Date(),
  });
  await database.insert(schema.learningTracks).values({
    id: trackId,
    kind: 'method',
    slug: `test-${trackId}`,
    title: 'Método',
    status: 'published',
  });
  await database.insert(schema.learningStages).values(
    stages.map((id, position) => ({
      id,
      trackId,
      slug: `etapa-${position + 1}`,
      title: `Etapa ${position + 1}`,
      position,
      status: 'published' as const,
    })),
  );
  await database.insert(schema.learningModules).values(
    modules.map((id, position) => ({
      id,
      stageId: stages[position]!,
      slug: 'modulo',
      title: 'Módulo',
      status: 'published' as const,
    })),
  );
  await database.insert(schema.learningLessons).values([
    { id: lessons[0], moduleId: modules[0]!, slug: 'base', title: 'Base', status: 'published' },
    {
      id: lessons[2],
      moduleId: modules[2]!,
      slug: 'apoio',
      title: 'Aula de apoio',
      status: 'published',
    },
    {
      id: lessons[3],
      moduleId: modules[2]!,
      slug: 'fechada',
      title: 'Outra aula',
      position: 1,
      status: 'published',
    },
    {
      id: lessons[4],
      moduleId: modules[1]!,
      slug: 'outra-acao',
      title: 'Outra ação do plano',
      position: 1,
      status: 'published',
    },
  ]);
  await database.insert(schema.learningLessons).values({
    id: lessons[1],
    moduleId: modules[1]!,
    slug: 'acao',
    title: 'Ação do plano',
    relatedLessonId: lessons[2],
    status: 'published',
  });
  await database.insert(schema.learningContentBlocks).values(
    blocks.map((id, index) => ({
      id,
      lessonId: lessons[index + 2]!,
      kind: 'file' as const,
      data: {
        storageKey: 'test/material.pdf',
        fileName: 'material.pdf',
        contentType: 'application/pdf',
        size: 17,
      },
    })),
  );
  const videoId = randomUUID();
  await database.insert(schema.learningContentBlocks).values(
    [lessons[2]!, lessons[3]!].map((lessonId) => ({
      lessonId,
      kind: 'video' as const,
      data: { provider: 'pandavideo' as const, videoId },
    })),
  );
  await database
    .insert(schema.learningLessonProgress)
    .values({ userId, lessonId: lessons[0]!, completedAt: new Date() });

  const { getSllLessonViewer } = await import('@/features/sll/server/lesson-viewer');
  const { getLessonMaterials } = await import('@/features/sll/tools/server/materials');
  const { getTrackStageAccess } = await import('@/features/sll/server/stage-lock');
  const { recordSllLessonView, saveSllLessonPosition, setSllLessonCompletion } =
    await import('@/features/sll/server/progress-actions');
  const { GET } = await import('@/app/api/sll/material/[blockId]/route');
  const material = (id: string) =>
    GET(new Request('http://localhost/material'), { params: Promise.resolve({ blockId: id }) });
  // Todas as etapas do Método ficam abertas desde o início: a Etapa 1 só tem uma aula concluída
  // e a Etapa 2 nenhuma, mas as duas aulas da Biblioteca abrem por inteiro.
  expect(
    (await getTrackStageAccess(userId, trackId))?.stages.map((stage) => stage.isUnlocked),
  ).toEqual([true, true, true]);
  for (const lessonId of [lessons[2]!, lessons[3]!]) {
    expect((await getSllLessonViewer(lessonId))?.blocks).toHaveLength(2);
  }
  expect((await getSllLessonViewer(lessons[2]!))?.lessons.map((item) => item.id)).toEqual([
    lessons[2]!,
    lessons[3]!,
  ]);
  expect((await getSllLessonViewer(lessons[2]!))?.lesson.nextId).toBe(lessons[3]!);
  const observedAt = Date.now();
  for (const lessonId of [lessons[2]!, lessons[3]!]) {
    expect((await recordSllLessonView(trackId, lessonId)).saved).toBe(true);
    expect((await saveSllLessonPosition(trackId, lessonId, 30, videoId, observedAt)).saved).toBe(
      true,
    );
    expect((await setSllLessonCompletion(trackId, lessonId, true)).saved).toBe(true);
  }
  // Um ponto do vídeo que chega depois da conclusão não volta a posição da aula concluída.
  expect(
    (await saveSllLessonPosition(trackId, lessons[2]!, 45, videoId, Date.now() + 1)).saved,
  ).toBe(true);
  expect(
    (
      await database.query.learningLessonProgress.findFirst({
        where: eq(schema.learningLessonProgress.lessonId, lessons[2]!),
      })
    )?.lastPositionSeconds,
  ).toBe(0);
  const allowedMaterial = await material(blocks[0]!);
  expect(allowedMaterial.status).toBe(200);
  expect(await allowedMaterial.text()).toBe('Material de teste');
  expect((await material(blocks[1]!)).status).toBe(200);
  const listed = await getLessonMaterials();
  expect(listed.find((item) => item.lessonId === lessons[2])?.destination).toBe(
    `/api/sll/material/${blocks[0]}`,
  );
  expect(listed.find((item) => item.lessonId === lessons[3])?.destination).toBe(
    `/api/sll/material/${blocks[1]}`,
  );

  // Desfazer a conclusão da Etapa 1 não fecha nada de novo.
  await database
    .update(schema.learningLessonProgress)
    .set({ completedAt: null })
    .where(eq(schema.learningLessonProgress.lessonId, lessons[0]!));
  expect((await getSllLessonViewer(lessons[3]!))?.blocks).toHaveLength(2);
  expect((await material(blocks[1]!)).status).toBe(200);

  // Gravações de progresso da mesma trilha esperam a trava uma da outra, na ordem de chegada.
  await database
    .update(schema.learningLessonProgress)
    .set({ completedAt: new Date() })
    .where(eq(schema.learningLessonProgress.lessonId, lessons[0]!));
  const blocker = await pool.connect();
  let undo: ReturnType<typeof setSllLessonCompletion> | undefined;
  let view: ReturnType<typeof recordSllLessonView> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `sll-progress:${userId}:${trackId}`,
    ]);
    undo = setSllLessonCompletion(trackId, lessons[0]!, false);
    await waitForLock('advisory');
    view = recordSllLessonView(trackId.toUpperCase(), lessons[4]!.toUpperCase());
    await waitForLock('advisory', 2);
    await blocker.query('commit');
    expect(await undo).toMatchObject({ saved: true, completed: false });
    expect(await view).toMatchObject({ saved: true });
    expect(
      await database.query.learningLessonProgress.findFirst({
        where: eq(schema.learningLessonProgress.lessonId, lessons[4]!),
      }),
    ).toBeDefined();
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await Promise.allSettled([undo, view]);
  }

  // A sessão encerrada enquanto a gravação esperava a trava não grava mais nada.
  const revoke = await pool.connect();
  let pending: ReturnType<typeof recordSllLessonView> | undefined;
  try {
    await revoke.query('begin');
    await revoke.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `sll-progress:${userId}:${trackId}`,
    ]);
    pending = recordSllLessonView(trackId, lessons[0]!);
    await waitForLock('advisory');
    await revoke.query('delete from session where id = $1', [sessionId]);
    await revoke.query('commit');
    expect((await pending).saved).toBe(false);
  } finally {
    await revoke.query('rollback');
    revoke.release();
    await pending;
  }
}, 15_000);
