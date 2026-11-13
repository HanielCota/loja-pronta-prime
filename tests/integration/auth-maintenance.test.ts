import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { pruneExpiredAuthRows } from '@/features/auth/server/maintenance';
import { reconcileMissingVisitExits } from '@/features/staff/server/visit-reconciliation';
import { db } from '@/server/db';
import { rejection } from '../support/rejection';

afterAll(() => db.$client.end());

test('authentication cleanup skips locked rows and deletes at most one oldest batch per table', async () => {
  const id = randomUUID();
  const prefix = `cleanup-${id}-`;
  const blocker = await db.$client.connect();
  try {
    await db.$client.query('insert into "user" (id, name, email) values ($1, $2, $3)', [
      id,
      'Cleanup fixture',
      `${id}@example.invalid`,
    ]);
    for (const table of ['session', 'verification']) {
      const columns =
        table === 'session'
          ? 'id, token, user_id, expires_at, updated_at'
          : 'id, identifier, value, expires_at, updated_at';
      await db.$client.query(
        `insert into ${table} (${columns})
          select $1 || i, $1 || i, $2,
            (statement_timestamp() at time zone 'UTC') - interval '8 days' + i * interval '1 second',
            statement_timestamp() at time zone 'UTC'
          from generate_series(0, 5001) i
          union all
          select $1 || 'recent', $1 || 'recent', $2,
            (statement_timestamp() at time zone 'UTC') - interval '6 days',
            statement_timestamp() at time zone 'UTC'`,
        [prefix, id],
      );
    }

    await blocker.query('begin');
    await blocker.query('select id from session where id = $1 for update', [`${prefix}0`]);
    await blocker.query('select id from verification where id = $1 for update', [`${prefix}0`]);
    await pruneExpiredAuthRows();

    for (const table of ['session', 'verification']) {
      const { rows } = await db.$client.query<{ id: string }>(
        `select id from ${table} where id like $1 order by id`,
        [`${prefix}%`],
      );
      expect(rows.map((row) => row.id)).toEqual([`${prefix}0`, `${prefix}5001`, `${prefix}recent`]);
    }

    await blocker.query('rollback');
    await Promise.all([pruneExpiredAuthRows(), pruneExpiredAuthRows()]);
    for (const table of ['session', 'verification']) {
      const { rows } = await db.$client.query<{ id: string }>(
        `select id from ${table} where id like $1`,
        [`${prefix}%`],
      );
      expect(rows).toEqual([{ id: `${prefix}recent` }]);
    }
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await db.$client.query('delete from verification where id like $1', [`${prefix}%`]);
    await db.$client.query('delete from "user" where id = $1', [id]);
  }
}, 15_000);

test('reconciliation advances past completed starts and repairs missing exits without guessing a reason', async () => {
  const prefix = `reconcile-${randomUUID()}-`;
  const student = randomUUID();
  const staff = randomUUID();
  const beforeCursor = `${prefix}missing-first`;
  const afterCursor = `${prefix}missing-last`;
  const recent = `${prefix}recent`;
  const active = `${prefix}active`;
  try {
    await db.$client.query(
      'insert into "user" (id, name, email) values ($1, $1, $3), ($2, $2, $4)',
      [student, staff, `${student}@example.invalid`, `${staff}@example.invalid`],
    );
    await db.$client.query(
      `insert into session (id, token, user_id, impersonated_by, expires_at, updated_at)
       values ($1, $1, $2, $3, timezone('UTC', now()) + interval '4 minutes', timezone('UTC', now()))`,
      [active, student, staff],
    );
    await db.$client.query(
      `insert into support_impersonation_log (kind, session_id, action, created_at)
       select events.kind, $1 || i, 'existing event',
         '2000-01-01'::timestamp + i * interval '1 microsecond'
       from generate_series(1, 4999) i cross join (values ('started'), ('ended')) events(kind)`,
      [prefix],
    );
    await db.$client.query(
      `insert into support_impersonation_log (kind, session_id, staff_id, student_id, action, created_at)
       values ('started', $1, $6, $5, 'entrar como aluna', '2000-01-01'),
              ('started', $2, $6, $5, 'entrar como aluna', '2000-01-01 00:00:00.005'),
              ('started', $3, $6, $5, 'entrar como aluna', timezone('UTC', now())),
              ('started', $4, $6, $5, 'entrar como aluna', '2000-01-01 00:00:00.006')`,
      [beforeCursor, afterCursor, recent, active, student, staff],
    );
    // The foreign key clears deleted accounts but keeps the surviving attribution.
    await db.$client.query('delete from "user" where id = $1', [staff]);
    const readExits = async () =>
      (
        await db.$client.query(
          `select session_id, action, staff_id, student_id from support_impersonation_log
           where kind = 'ended' and session_id = any($1) order by session_id`,
          [[beforeCursor, afterCursor, recent, active]],
        )
      ).rows;
    const exit = (id: string) => ({
      session_id: id,
      action: 'sessão encerrada sem motivo registrado',
      staff_id: null,
      student_id: student,
    });
    const [cursor, concurrentCursor] = await Promise.all([
      reconcileMissingVisitExits(null),
      reconcileMissingVisitExits(null),
    ]);
    expect(cursor?.createdAt).toBe('2000-01-01 00:00:00.004999');
    expect(concurrentCursor).toEqual(cursor);
    expect(await readExits()).toEqual([exit(beforeCursor)]);

    const last = await reconcileMissingVisitExits(cursor);
    expect(last?.createdAt).toBe('2000-01-01 00:00:00.006');
    expect(await readExits()).toEqual([exit(beforeCursor), exit(afterCursor)]);
    expect(await reconcileMissingVisitExits(last)).toBeNull();
  } finally {
    await db.$client.query('delete from support_impersonation_log where session_id like $1', [
      `${prefix}%`,
    ]);
    await db.$client.query('delete from "user" where id = any($1)', [[student, staff]]);
  }
}, 15_000);

test('expired visits are pruned and audited once, while locked sessions and the return window are preserved', async () => {
  const staffId = randomUUID();
  const studentId = randomUUID();
  const expired = randomUUID();
  const locked = randomUUID();
  const finished = randomUUID();
  const grace = randomUUID();
  const visitIds = [expired, locked, finished, grace];
  const blocker = await db.$client.connect();
  try {
    await db.$client.query(
      'insert into "user" (id, name, email) values ($1, $1, $3), ($2, $2, $4)',
      [staffId, studentId, `${staffId}@example.invalid`, `${studentId}@example.invalid`],
    );
    await db.$client.query(
      `insert into session (id, token, user_id, impersonated_by, created_at, expires_at, updated_at)
       select visit.id, visit.id, $2, $3, timezone('UTC', now()) - interval '1 hour',
         timezone('UTC', now()) + visit.expiry_delta::interval, timezone('UTC', now())
       from unnest($1::text[], array['-1 minute', '-8 days', '-1 minute', '4 minutes']) visit(id, expiry_delta)`,
      [visitIds, studentId, staffId],
    );
    await db.$client.query(
      `insert into support_impersonation_log (kind, session_id, staff_id, student_id, action)
       select 'started', visit.id, $2, $3, 'entrar como aluna' from unnest($1::text[]) visit(id)
       union all select 'ended', $4, $2, $3, 'voltar ao painel'`,
      [visitIds, staffId, studentId, finished],
    );
    const readSessions = async () =>
      (
        await db.$client.query<{ id: string }>('select id from session where id = any($1)', [
          visitIds,
        ])
      ).rows
        .map(({ id }) => id)
        .toSorted();
    const readExits = async () =>
      (
        await db.$client.query<{
          session_id: string;
          action: string;
          staff_id: string;
          student_id: string;
        }>(
          "select session_id, action, staff_id, student_id from support_impersonation_log where session_id = any($1) and kind = 'ended'",
          [visitIds],
        )
      ).rows;
    const exit = (sessionId: string, action = 'expirou') => ({
      session_id: sessionId,
      staff_id: staffId,
      student_id: studentId,
      action,
    });

    await pruneExpiredAuthRows(AbortSignal.abort());
    expect(await readSessions()).toEqual(visitIds.toSorted());

    await db.$client.query(
      "alter table support_impersonation_log add constraint fixture_expiry_audit_failure check (kind <> 'ended' or action <> 'expirou') not valid",
    );
    try {
      const failure = await rejection(pruneExpiredAuthRows());
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).cause).toMatchObject({ code: '23514' });
      expect(await readSessions()).toEqual(visitIds.toSorted());
      expect(await readExits()).toEqual([exit(finished, 'voltar ao painel')]);
    } finally {
      await db.$client.query(
        'alter table support_impersonation_log drop constraint fixture_expiry_audit_failure',
      );
    }

    await blocker.query('begin');
    await blocker.query('select id from session where id = $1 for update', [locked]);
    await Promise.all([pruneExpiredAuthRows(), pruneExpiredAuthRows()]);
    expect(await readSessions()).toEqual([locked, grace].toSorted());
    expect(await readExits()).toEqual(
      expect.arrayContaining([exit(expired), exit(finished, 'voltar ao painel')]),
    );
    expect(await readExits()).toHaveLength(2);

    await blocker.query('rollback');
    await pruneExpiredAuthRows();
    expect(await readSessions()).toEqual([grace]);
    expect(await readExits()).toEqual(
      expect.arrayContaining([exit(expired), exit(finished, 'voltar ao painel'), exit(locked)]),
    );
    expect(await readExits()).toHaveLength(3);
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await db.$client.query('delete from support_impersonation_log where session_id = any($1)', [
      visitIds,
    ]);
    await db.$client.query('delete from "user" where id = any($1)', [[staffId, studentId]]);
  }
}, 15_000);
