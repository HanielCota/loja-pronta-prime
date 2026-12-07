import { afterAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { rejection } from '../support/rejection';

/**
 * "Entrar como aluna" de ponta a ponta, com o banco de verdade e o plugin admin do Better Auth:
 * os cookies passam por um pote em memória no lugar do `next/headers`, do jeito que o
 * `nextCookies` grava numa Server Action.
 */

const origin = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const jar = new Map<string, string>();

const cookieStore = {
  get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  has: (name: string) => jar.has(name),
  set: (name: string, value: string, options?: { maxAge?: number; expires?: Date }) => {
    const expired =
      options?.maxAge === 0 || (options?.expires && options.expires.getTime() < Date.now());
    if (expired || value === '') {
      jar.delete(name);
      return;
    }
    jar.set(name, value);
  },
  delete: (name: string) => jar.delete(name),
};

/** Quando preenchido, `headers()` devolve sempre o mesmo objeto, como numa requisição só do Next. */
let sameRequest: Headers | null = null;

const nextHeaders = () => ({
  headers: async () =>
    sameRequest ??
    new Headers({
      cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
      origin,
      host: new URL(origin).host,
    }),
  cookies: async () => cookieStore,
});
mock.module('next/headers', nextHeaders);
mock.module('next/headers.js', nextHeaders);
mock.module('next/navigation', () => ({
  redirect: (path: string) => {
    throw Object.assign(new Error(`redirect:${path}`), {
      digest: `NEXT_REDIRECT;replace;${path};307;`,
    });
  },
  notFound: () => {
    throw Object.assign(new Error('not found'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  },
  unstable_rethrow: (error: unknown) => {
    if (typeof error === 'object' && error !== null && 'digest' in error) throw error;
  },
}));
mock.module('next/cache', () => ({
  refresh: () => {},
  revalidatePath: () => {},
  revalidateTag: () => {},
  updateTag: () => {},
  unstable_cache: (read: (...args: unknown[]) => unknown) => read,
}));

process.env.OPENAI_API_KEY ??= 'unused-in-integration-tests';
const transcribeSpeech = mock(
  async (_audio: File, _signal: AbortSignal) => 'Uma gravação de teste',
);
mock.module('@/features/brand/logo-studio/server/transcribe', () => ({ transcribeSpeech }));

const { auth } = await import('@/server/auth/auth');
const { db } = await import('@/server/db');
const {
  account,
  manualProductGrants,
  session,
  studentExperiences,
  studentProducts,
  storeOnboarding,
  supportImpersonationLog,
  user,
  userPresence,
} = await import('@/server/db/schema');
const { getActiveSession, getSessionState, getVisit } =
  await import('@/features/auth/server/session');
const { runAsStudent } = await import('@/features/staff/server/impersonation');
const { leaveVisit, startVisit } = await import('@/features/staff/server/visit-actions');
const { signOutOtherDevices, updateName } = await import('@/features/auth/server/profile');
const { markMyTicketRead } = await import('@/features/support/server/actions');
const { POST: presence } = await import('@/app/api/presence/route');
const { POST: lessonView } = await import('@/app/api/sll/progress/view/route');
const { POST: speech } = await import('@/app/(member)/loja-pronta/marca/transcrever/route');

const password = 'senha da equipe de teste';
const users: string[] = [];

async function createAccount(role: string, mustChangePassword = false) {
  const id = randomUUID();
  users.push(id);
  const context = await auth.$context;
  await db.insert(user).values({
    id,
    name: `Conta ${role}`,
    email: `${id}@example.invalid`,
    emailVerified: true,
    role,
    mustChangePassword,
  });
  await db.insert(account).values({
    id,
    accountId: id,
    providerId: 'credential',
    userId: id,
    password: await context.password.hash(password),
  });
  return id;
}

/** Entra pela API do servidor e põe os cookies da sessão no pote. */
async function signInAs(id: string) {
  jar.clear();
  const { headers } = await auth.api.signInEmail({
    body: { email: `${id}@example.invalid`, password },
    returnHeaders: true,
  });
  for (const cookie of headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const separator = pair!.indexOf('=');
    jar.set(pair!.slice(0, separator), decodeURIComponent(pair!.slice(separator + 1)));
  }
}

function visitForm(studentId: string, extra: Record<string, string> = {}) {
  const form = new FormData();
  form.set('aluna', studentId);
  form.set('voltar', '/admin/chamados');
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  return form;
}

async function logOf(studentId: string) {
  return db
    .select()
    .from(supportImpersonationLog)
    .where(eq(supportImpersonationLog.studentId, studentId))
    .orderBy(supportImpersonationLog.createdAt);
}

async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('redirect:'))
      return error.message.slice(9);
    throw error;
  }
  throw new Error('esperava um redirect');
}

const adminId = await createAccount('admin');
const agentId = await createAccount('user,support_agent');
const studentId = await createAccount('user');

beforeEach(async () => {
  await signInAs(adminId);
});

afterAll(async () => {
  await db.delete(supportImpersonationLog).where(inArray(supportImpersonationLog.staffId, users));
  await db.delete(user).where(inArray(user.id, users));
  await db.$client.end();
});

test('o admin entra, age com o próprio nome registrado e volta ao painel', async () => {
  const started = await startVisit(visitForm(studentId, { destino: '/sll/cursos' }));
  expect(started).toEqual({ ok: true, redirectTo: '/sll/cursos' });

  const visit = await getVisit();
  expect(visit?.studentId).toBe(studentId);
  expect(visit?.staffId).toBe(adminId);
  expect(visit?.over).toBe(false);

  // Permitida: roda e fica registrada com o nome de quem entrou, inclusive quando redireciona.
  expect(await runAsStudent('saveBrandName', async () => 'feito')).toBe('feito');
  expect(
    await redirectOf(() =>
      runAsStudent('chooseExpert', async () => {
        throw Object.assign(new Error('redirect:/sll/plano?resultado=ok'), {
          digest: 'NEXT_REDIRECT;replace;/sll/plano?resultado=ok;307;',
        });
      }),
    ),
  ).toBe('/sll/plano?resultado=ok');

  expect(await leaveVisit()).toEqual({ end: 'returned' });
  const state = await getSessionState();
  expect(state.status === 'active' ? state.session.user.id : null).toBe(adminId);

  const log = await logOf(studentId);
  expect(log.map((row) => [row.kind, row.action, row.staffId, row.path])).toEqual([
    ['started', 'entrar como aluna', adminId, null],
    ['action', 'saveBrandName', adminId, null],
    ['action', 'chooseExpert', adminId, '/sll/plano'],
    ['ended', 'voltar ao painel', adminId, null],
  ]);
  expect(new Set(log.map((row) => row.sessionId)).size).toBe(1);
});

test('ação bloqueada é recusada e registrada como recusa', async () => {
  await startVisit(visitForm(studentId));
  const form = new FormData();
  form.set('name', 'Outro nome');
  expect(await redirectOf(() => updateName(undefined, form))).toBe(
    '/visita-bloqueada?acao=updateName',
  );
  const [student] = await db.select({ name: user.name }).from(user).where(eq(user.id, studentId));
  expect(student?.name).toBe('Conta user');
  const refused = (await logOf(studentId)).filter((row) => row.kind === 'refused');
  expect(refused.at(-1)?.action).toBe('updateName');
  await leaveVisit();
});

test('a visita não marca presença nem leitura da aluna', async () => {
  await startVisit(visitForm(studentId));
  const response = await presence(
    new Request(`${origin}/api/presence`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ path: '/sll' }),
    }),
  );
  expect(response.status).toBe(204);
  expect(await db.select().from(userPresence).where(eq(userPresence.userId, studentId))).toEqual(
    [],
  );
  expect(await markMyTicketRead(1, randomUUID())).toBeUndefined();
  expect((await logOf(studentId)).some((row) => row.action === 'markMyTicketRead')).toBe(false);
  await leaveVisit();
});

function speechRequest(body: BodyInit, contentType?: string) {
  const headers = new Headers({ origin });
  if (contentType) {
    headers.set('content-type', contentType);
  }

  return new Request(`${origin}/loja-pronta/marca/transcrever`, {
    method: 'POST',
    headers,
    body,
  });
}

async function speechStudent() {
  const userId = await createAccount('user');
  await db.insert(studentProducts).values({ userId, product: 'loja-pronta' });
  await db.insert(manualProductGrants).values({ userId, product: 'loja-pronta' });
  await db
    .insert(storeOnboarding)
    .values({ userId, completedAt: new Date(), whatsapp: '11987654321' });
  return userId;
}

function speechForm() {
  const form = new FormData();
  form.set('audio', new File(['sample'], 'private-name.ogg', { type: 'audio/ogg' }));
  return form;
}

test('staff visits cannot spend a student transcription allowance', async () => {
  const accountId = await speechStudent();
  transcribeSpeech.mockClear();
  await startVisit(visitForm(accountId));
  try {
    const response = await speech(speechRequest(speechForm()));
    expect(response.status).toBe(403);
    expect(transcribeSpeech).not.toHaveBeenCalled();
    expect((await logOf(accountId)).at(-1)).toMatchObject({
      kind: 'refused',
      action: 'transcribeBrandSpeech',
    });
  } finally {
    await leaveVisit();
  }
});

test('speech sends a fixed filename and withholds results after access expires', async () => {
  const accountId = await speechStudent();
  await signInAs(accountId);
  transcribeSpeech.mockClear();

  const valid = await speech(speechRequest(speechForm()));
  expect(valid.status).toBe(200);
  expect(valid.headers.get('cache-control')).toBe('no-store');
  expect(await valid.json()).toEqual({ text: 'Uma gravação de teste' });
  expect(transcribeSpeech.mock.calls[0]?.[0].name).toBe('recording.ogg');

  transcribeSpeech.mockImplementationOnce(async () => {
    await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, accountId));
    return 'A withheld transcription';
  });
  const revoked = await speech(speechRequest(speechForm()));
  expect(revoked.status).toBe(403);
  expect(await revoked.json()).not.toHaveProperty('text');
});

test('a session removed during the upload prevents provider I/O', async () => {
  const accountId = await speechStudent();
  await signInAs(accountId);
  transcribeSpeech.mockClear();
  const original = speechRequest(speechForm());
  const bytes = new Uint8Array(await original.arrayBuffer());
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        await db.delete(session).where(eq(session.userId, accountId));
        controller.enqueue(bytes);
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const response = await speech(
    speechRequest(body, original.headers.get('content-type') ?? undefined),
  );
  expect(response.status).toBe(403);
  expect(transcribeSpeech).not.toHaveBeenCalled();
});

test('depois de 1 hora tudo é recusado, mas ainda dá pra voltar ao painel', async () => {
  await startVisit(visitForm(studentId));
  const visit = await getVisit();
  await db
    .update(session)
    .set({ createdAt: new Date(Date.now() - 61 * 60 * 1000) })
    .where(eq(session.id, visit!.sessionId));

  expect((await getSessionState()).status).toBe('visit_over');
  expect(await redirectOf(() => runAsStudent('saveBrandName', async () => 'feito'))).toBe(
    '/visita-encerrada',
  );
  expect(await leaveVisit()).toEqual({ end: 'returned' });
  const state = await getSessionState();
  expect(state.status === 'active' ? state.session.user.id : null).toBe(adminId);
});

test('conta da equipe, a própria e aluna sem senha criada são recusadas', async () => {
  const pending = await createAccount('user', true);
  expect(await startVisit(visitForm(agentId))).toEqual({
    ok: false,
    message: 'Contas da equipe não podem ser acessadas.',
  });
  expect(await startVisit(visitForm(adminId))).toEqual({
    ok: false,
    message: 'Essa é a sua própria conta.',
  });
  expect(await startVisit(visitForm(pending))).toEqual({
    ok: false,
    message: 'A aluna ainda não criou a senha.',
  });
  // O próprio plugin também recusa a equipe como alvo, mesmo chamado direto.
  await rejection(
    auth.api.impersonateUser({
      body: { userId: agentId },
      headers: await (await nextHeaders().headers)(),
    }),
  );
  expect(await getVisit()).toBeNull();
});

test('quem não é admin não entra como aluna', async () => {
  await signInAs(agentId);
  expect(await startVisit(visitForm(studentId))).toEqual({
    ok: false,
    message: 'Você não tem acesso a isso.',
  });
  const started = await db
    .select()
    .from(supportImpersonationLog)
    .where(
      and(
        eq(supportImpersonationLog.staffId, agentId),
        eq(supportImpersonationLog.kind, 'started'),
      ),
    );
  expect(started).toEqual([]);
});

test.each(['staff session', 'student account'])(
  'starting a visit rechecks the %s after waiting for the account lock',
  async (changed) => {
    const student = await createAccount('user');
    const staff = await getActiveSession();
    expect(staff?.user.id).toBe(adminId);
    const originalCookies = [...jar];
    const blocker = await db.$client.connect();
    let pending: ReturnType<typeof startVisit> | undefined;
    try {
      await blocker.query('begin');
      await blocker.query('select id from "user" where id = $1 for update', [student]);
      pending = startVisit(visitForm(student));
      void pending.catch(() => {});
      const deadline = Date.now() + 5_000;
      let waiting = false;
      while (Date.now() < deadline) {
        const result = await db.$client.query(
          "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like '%for no key update%'",
        );
        if (result.rowCount) {
          waiting = true;
          break;
        }

        await Bun.sleep(20);
      }

      expect(waiting).toBe(true);
      if (changed === 'staff session') {
        await blocker.query('delete from session where id = $1', [staff?.session.id]);
      } else {
        await blocker.query('update "user" set banned = true where id = $1', [student]);
      }

      await blocker.query('commit');
      expect(await pending).toEqual({
        ok: false,
        message:
          changed === 'staff session' ? 'Você não tem acesso a isso.' : 'A conta está bloqueada.',
      });
      expect([...jar]).toEqual(originalCookies);
      expect(await db.query.session.findMany({ where: eq(session.userId, student) })).toEqual([]);
      expect(await logOf(student)).toEqual([]);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await pending?.catch(() => {});
    }
  },
  15_000,
);

test('failed visit auditing rolls back session creation and leaves the staff cookies intact', async () => {
  const student = await createAccount('user');
  const originalCookies = [...jar];
  // The constraint applies only to this fixture and fails after Better Auth creates the session.
  await db.$client.query(
    `alter table support_impersonation_log add constraint fixture_visit_audit_failure
      check (student_id <> '${student}')`,
  );
  const report = spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await startVisit(visitForm(student))).toEqual({
      ok: false,
      message: 'Não foi possível entrar na conta agora. Tente de novo.',
    });
    expect([...jar]).toEqual(originalCookies);
    expect(await db.query.session.findMany({ where: eq(session.userId, student) })).toEqual([]);
    expect(await logOf(student)).toEqual([]);
  } finally {
    report.mockRestore();
    await db.$client.query(
      'alter table support_impersonation_log drop constraint fixture_visit_audit_failure',
    );
  }
});

test('a rota HTTP do plugin admin está desligada', async () => {
  const response = await auth.handler(
    new Request(`${origin}/api/auth/admin/impersonate-user`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ userId: studentId }),
    }),
  );
  expect(response.status).toBe(404);
});

test('signing out other devices from the staff account closes and audits its visits', async () => {
  const staff = await createAccount('admin');
  await signInAs(staff);
  const originalCookies = [...jar];
  expect((await startVisit(visitForm(studentId))).ok).toBe(true);
  const visit = await getVisit();
  jar.clear();
  for (const [name, value] of originalCookies) {
    jar.set(name, value);
  }

  await signOutOtherDevices();
  expect((await getActiveSession())?.user.id).toBe(staff);
  expect(
    await db.query.session.findFirst({ where: eq(session.id, visit!.sessionId) }),
  ).toBeUndefined();
  const exit = (await logOf(studentId)).find(
    (row) => row.sessionId === visit!.sessionId && row.kind === 'ended',
  );
  expect(exit?.action).toBe('sessões desconectadas');
});

test('a missing return cookie closes the visit and logs no session identifiers', async () => {
  await startVisit(visitForm(studentId));
  const visit = await getVisit();
  const context = await auth.$context;
  jar.delete(context.createAuthCookie('admin_session').name);
  const report = spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await leaveVisit()).toEqual({ end: 'signed_out' });
    expect(report.mock.calls).toContainEqual([
      '[support] não foi possível devolver a sessão da equipe.',
      { kind: 'APIError', status: 500 },
    ]);
    expect(JSON.stringify(report.mock.calls)).not.toContain(visit!.sessionId);
  } finally {
    report.mockRestore();
  }

  expect(await getVisit()).toBeNull();
  expect(await db.select().from(session).where(eq(session.id, visit!.sessionId))).toEqual([]);
  const log = await logOf(studentId);
  expect(log.at(-1)?.action).toBe('saída sem devolver a sessão');
});

test('an expired, revoked or non-administrative session is never restored after a visit', async () => {
  const context = await auth.$context;
  const cookie = context.authCookies.sessionToken.name;
  const returnCookie = context.createAuthCookie('admin_session').name;
  for (const change of ['expired', 'revoked', 'role', 'blocked', 'temporary'] as const) {
    const actor = await createAccount('admin');
    await signInAs(actor);
    const originalSession = await getActiveSession();
    expect(originalSession?.user.id).toBe(actor);
    expect((await startVisit(visitForm(studentId))).ok).toBe(true);
    const visit = await getVisit();
    if (change === 'expired') {
      await db
        .update(session)
        .set({ expiresAt: new Date(0) })
        .where(eq(session.id, originalSession!.session.id));
    } else if (change === 'revoked') {
      await db.delete(session).where(eq(session.id, originalSession!.session.id));
    } else {
      const update = {
        role: { role: 'user' },
        blocked: { banned: true },
        temporary: { mustChangePassword: true },
      }[change];
      await db.update(user).set(update).where(eq(user.id, actor));
    }

    expect(await leaveVisit()).toEqual({ end: 'signed_out' });
    expect(jar.has(cookie)).toBe(false);
    expect(jar.has(returnCookie)).toBe(false);
    expect(await getActiveSession()).toBeNull();
    expect(
      await db.query.session.findFirst({ where: eq(session.id, visit!.sessionId) }),
    ).toBeUndefined();
    const exit = (await logOf(studentId)).find(
      (row) => row.sessionId === visit!.sessionId && row.kind === 'ended',
    );
    expect(exit?.action).toBe('saída sem devolver a sessão');
  }
});

test('returning from a visit waits for an in-flight administrator role change', async () => {
  const actor = await createAccount('admin');
  await signInAs(actor);
  expect((await startVisit(visitForm(studentId))).ok).toBe(true);
  const visitCookies = [...jar];
  const blocker = await db.$client.connect();
  let pending: ReturnType<typeof leaveVisit> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query('update "user" set role = $2 where id = $1', [actor, 'user']);
    pending = leaveVisit();
    void pending.catch(() => {});

    const deadline = Date.now() + 5_000;
    let waiting = false;
    while (Date.now() < deadline) {
      const result = await db.$client.query(
        "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like '%from \"user\"%for share%'",
      );
      if (result.rowCount) {
        waiting = true;
        break;
      }

      await Bun.sleep(20);
    }

    expect(waiting).toBe(true);
    expect([...jar]).toEqual(visitCookies);
    await blocker.query('commit');
    expect(await pending).toEqual({ end: 'signed_out' });
    expect(await getActiveSession()).toBeNull();
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await pending?.catch(() => {});
  }
}, 15_000);

test('visita abandonada que venceu sozinha ganha a saída "expirou" na próxima entrada', async () => {
  await startVisit(visitForm(studentId));
  const abandoned = await getVisit();
  // A aba foi fechada sem "Voltar ao painel" e a sessão do plugin venceu.
  await db
    .update(session)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(session.id, abandoned!.sessionId));
  await signInAs(adminId);
  await startVisit(visitForm(studentId));
  await leaveVisit();
  const ended = (await logOf(studentId)).filter(
    (row) => row.sessionId === abandoned!.sessionId && row.kind === 'ended',
  );
  expect(ended.map((row) => row.action)).toEqual(['expirou']);
});

test('a aula do SLL aberta na visita responde JSON neutro, sem erro na tela', async () => {
  await startVisit(visitForm(studentId));
  const response = await lessonView(
    new Request(`${origin}/api/sll/progress/view`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ trackId: randomUUID(), lessonId: randomUUID() }),
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ saved: false, message: '' });
  await leaveVisit();
});

test('the Pri view route rejects a student whose SLL access only includes Zé', async () => {
  const zeStudent = await createAccount('user');
  await db.insert(studentProducts).values({ userId: zeStudent, product: 'sll' });
  await db.insert(manualProductGrants).values({ userId: zeStudent, product: 'sll' });
  await db
    .insert(studentExperiences)
    .values({ userId: zeStudent, expert: 'ze', manualExpert: 'ze' });
  await signInAs(zeStudent);
  const response = await lessonView(
    new Request(`${origin}/api/sll/progress/view`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ trackId: randomUUID(), lessonId: randomUUID() }),
    }),
  );
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    saved: false,
    message: 'Este curso não está disponível para esta conta.',
  });
});

function heartbeat() {
  return presence(
    new Request(`${origin}/api/presence`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ path: '/perfil' }),
    }),
  );
}

test('presence rejects temporary credentials and caps heartbeats per authenticated account', async () => {
  await signInAs(await createAccount('user', true));
  expect((await heartbeat()).status).toBe(401);

  const accountId = await createAccount('user');
  await signInAs(accountId);
  sameRequest = await nextHeaders().headers();
  try {
    const results = await Promise.all(Array.from({ length: 61 }, heartbeat));
    expect(results.filter((response) => response.status === 204)).toHaveLength(60);
    expect(results.filter((response) => response.status === 429)).toHaveLength(1);
    expect(
      (await db.query.userPresence.findFirst({ where: eq(userPresence.userId, accountId) }))?.path,
    ).toBe('/perfil');
  } finally {
    sameRequest = null;
  }
});

test('presence rejects a session removed while the heartbeat body is being read', async () => {
  const accountId = await createAccount('user');
  await signInAs(accountId);
  sameRequest = await nextHeaders().headers();
  const bodyRead = Promise.withResolvers<void>();
  const bodyReady = Promise.withResolvers<void>();
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        bodyRead.resolve();
        await bodyReady.promise;
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ path: '/perfil' })));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const pending = presence(
    new Request(`${origin}/api/presence`, { method: 'POST', headers: { origin }, body }),
  );
  try {
    const reading = await Promise.race([
      bodyRead.promise.then(() => true),
      pending.then(() => false),
    ]);
    expect(reading).toBe(true);
    await db.delete(session).where(eq(session.userId, accountId));
    bodyReady.resolve();

    expect((await pending).status).toBe(401);
    expect(
      await db.query.userPresence.findFirst({ where: eq(userPresence.userId, accountId) }),
    ).toBeUndefined();
  } finally {
    bodyReady.resolve();
    sameRequest = null;
  }
});

test('presence times out and cancels a body that stops delivering data', async () => {
  const accountId = await createAccount('user');
  await signInAs(accountId);
  const cancel = mock(() => {});
  const body = new ReadableStream<Uint8Array>({ cancel }, { highWaterMark: 0 });
  const response = await presence(
    new Request(`${origin}/api/presence`, { method: 'POST', headers: { origin }, body }),
  );

  expect(response.status).toBe(408);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(
    await db.query.userPresence.findFirst({ where: eq(userPresence.userId, accountId) }),
  ).toBeUndefined();
}, 10_000);

test('numa requisição, o wrapper e as guardas leem a sessão uma vez só', async () => {
  const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
  sameRequest = new Headers({ cookie, origin, host: new URL(origin).host });
  const reads = spyOn(auth.api, 'getSession');
  try {
    await runAsStudent('saveBrandName', async () => {
      await getActiveSession();
      await getSessionState();
      await runAsStudent('chooseExpert', async () => getVisit());
    });
    expect(reads).toHaveBeenCalledTimes(1);
  } finally {
    reads.mockRestore();
    sameRequest = null;
  }
});

test('HTTP sign-out cannot bypass the audited visit exit', async () => {
  await startVisit(visitForm(studentId));
  const visit = await getVisit();
  const response = await auth.handler(
    new Request(`${origin}/api/auth/sign-out`, {
      method: 'POST',
      headers: {
        origin,
        'content-type': 'application/json',
        cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      body: '{}',
    }),
  );
  expect(response.status).toBe(404);
  expect((await getVisit())?.sessionId).toBe(visit?.sessionId);
  const { signOut } = await import('@/features/auth/server/sign-out');
  expect(await redirectOf(signOut)).toBe('/admin/chamados');
  expect(await getVisit()).toBeNull();
  expect(
    (await logOf(studentId)).some(
      (entry) => entry.sessionId === visit?.sessionId && entry.kind === 'ended',
    ),
  ).toBe(true);
});
