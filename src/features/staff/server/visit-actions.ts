'use server';

import { and, eq, sql } from 'drizzle-orm';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/server/db';
import { supportImpersonationLog, supportTicketEvents, supportTickets } from '@/server/db/schema';
import { createStaffVisitSession } from '@/server/auth/auth';
import { lockAdminAccountTarget } from '@/features/admin/server/current-session';
import { readStaffSession } from '@/features/staff/server/staff-guard';
import { endVisit, type VisitEnd } from '@/features/staff/server/impersonation';
import { closeOpenVisits } from '@/features/staff/server/visit-lock';
import {
  startVisitSchema,
  ticketNumberOf,
  visitDestination,
  visitRefusalReason,
} from '@/features/staff/visit-target';
import { STAFF_HOME } from '@/features/staff/visit-window';

export type VisitStartResult = { ok: true; redirectTo: string } | { ok: false; message: string };

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * O chamado que motivou a visita vai pro registro da entrada e pro histórico do chamado. Só um
 * chamado da própria aluna: um número trocado no formulário não suja o histórico de outra.
 */
async function linkTicket(
  tx: Transaction,
  number: number,
  visit: { staffId: string; studentId: string; sessionId: string },
): Promise<void> {
  const [ticket] = await tx
    .select({ id: supportTickets.id })
    .from(supportTickets)
    .where(and(eq(supportTickets.number, number), eq(supportTickets.requesterId, visit.studentId)))
    .limit(1)
    .for('share');
  if (!ticket) {
    return;
  }

  await tx
    .update(supportImpersonationLog)
    .set({ ticketId: ticket.id })
    .where(
      and(
        eq(supportImpersonationLog.sessionId, visit.sessionId),
        eq(supportImpersonationLog.kind, 'started'),
      ),
    );
  await tx
    .insert(supportTicketEvents)
    .values({ ticketId: ticket.id, actorId: visit.staffId, type: 'impersonation_started' });
}

/**
 * "Entrar como aluna" (só quem tem `support.impersonate`, hoje o administrador): confere a equipe e
 * a aluna, abre a sessão e grava o registro na mesma transação. Os cookies assinados só vão pro
 * navegador depois do commit, então uma visita sem registro nunca chega a valer.
 */
export async function startVisit(form: FormData): Promise<VisitStartResult> {
  const session = await readStaffSession('support.impersonate');
  if (!session) {
    return { ok: false, message: 'Você não tem acesso a isso.' };
  }

  const parsed = startVisitSchema.safeParse({
    studentId: form.get('aluna'),
    destination: form.get('destino') || undefined,
  });
  if (!parsed.success) {
    return { ok: false, message: 'Conta não encontrada.' };
  }

  const { studentId, destination } = parsed.data;
  // Allow the visit without a ticket when the supplied ticket number is invalid.
  const ticketNumber = ticketNumberOf(form.get('numero'));

  const actor = { userId: session.user.id, sessionId: session.session.id };
  try {
    const requestHeaders = await headers();
    const cookieStore = await cookies();
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '10s'`);
      // Mesma chave da trava antiga: durante a troca de versão as duas réplicas se respeitam.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`support-visit:${actor.userId}`}))`,
      );
      const locked = await lockAdminAccountTarget(tx, actor, studentId);
      if (locked.status === 'admin_changed') {
        return { ok: false, message: 'Você não tem acesso a isso.' } as const;
      }

      const refusal = visitRefusalReason(
        locked.status === 'ready' ? locked.target : null,
        actor.userId,
      );
      if (refusal) {
        return { ok: false, message: refusal } as const;
      }

      await closeOpenVisits(tx, actor.userId);
      const visit = await createStaffVisitSession(tx, studentId, requestHeaders);
      const createdSession = visit.response.session;
      if (
        createdSession.userId !== studentId ||
        !('impersonatedBy' in createdSession) ||
        createdSession.impersonatedBy !== actor.userId
      ) {
        throw new Error('The visit session does not match the authorized accounts.');
      }

      const setCookie = visit.headers?.get('set-cookie');
      if (!setCookie) {
        throw new Error('The visit did not return session cookies.');
      }

      const visitRecord = {
        staffId: actor.userId,
        studentId,
        sessionId: createdSession.id,
      };
      await tx.insert(supportImpersonationLog).values({
        ...visitRecord,
        kind: 'started',
        action: 'entrar como aluna',
      });
      if (ticketNumber !== null) {
        await linkTicket(tx, ticketNumber, visitRecord);
      }

      return { ok: true, setCookie } as const;
    });
    if (!result.ok) {
      return result;
    }

    for (const [name, attributes] of parseSetCookieHeader(result.setCookie)) {
      cookieStore.set(name, attributes.value, toCookieOptions(attributes));
    }
  } catch (error) {
    console.error('[staff] Failed to start the staff visit.', {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return { ok: false, message: 'Não foi possível entrar na conta agora. Tente de novo.' };
  }

  return { ok: true, redirectTo: visitDestination(destination) };
}

/** Sem JavaScript, o formulário redireciona pelo servidor (a página carrega inteira de qualquer jeito). */
export async function startVisitForm(form: FormData): Promise<void> {
  const result = await startVisit(form);
  if (!result.ok) {
    const back = form.get('voltar');
    redirect(typeof back === 'string' && /^\/admin\/[\w/-]*$/.test(back) ? back : STAFF_HOME);
  }
  redirect(result.redirectTo);
}

/** "Voltar ao painel" com JavaScript: o navegador recarrega a página inteira depois. */
export async function leaveVisit(): Promise<{ end: VisitEnd }> {
  return { end: await endVisit() };
}

/**
 * "Voltar ao painel" sem JavaScript. Quando a sessão da equipe não voltou (ou a visita já tinha
 * acabado), vai pro login.
 */
export async function leaveVisitForm(): Promise<void> {
  const end = await endVisit();
  redirect(end === 'returned' ? STAFF_HOME : '/entrar');
}
