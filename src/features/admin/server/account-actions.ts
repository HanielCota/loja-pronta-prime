'use server';

import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { revalidateAdminOverview } from './overview-cache';
import { redirect } from 'next/navigation';
import { auth } from '@/server/auth/auth';
import { reportAuthError } from '@/server/auth/report-error';
import { db } from '@/server/db';
import {
  issueStudentTemporaryPassword,
  resetStudentForEmailRecovery,
} from './reset-student-password';
import {
  revokeAccountAccess,
  revokeEmailVerificationLinks,
  revokePasswordResetLinks,
} from '@/server/auth/credential-lifecycle';
import { sendRecoveryLink } from '@/server/auth/password-recovery';
import { revokeAccountSessions } from '@/server/auth/session-revocation';
import { isRetiredStudentPassword } from '@/server/auth/student-password';
import {
  account as authAccount,
  manualProductGrants,
  productAccessEvents,
  staffAuditLog,
  studentProducts,
  user,
} from '@/server/db/schema';
import { parseAccountEdit, withAdminRole } from '../account-edit';
import { parseNewAccount, type NewAccountErrors } from '../new-account';
import { hasAdminRole, isStudentRole } from '@/lib/account-roles';
import { progressResetMessage } from '../progress-reset';
import { requireAdmin } from './access';
import { env } from '@/config/env';
import { isStaffRole, parsePlatformOwners } from '@/features/staff/staff-access';
import { OWNER_ONLY_STAFF_CHANGE, mustReverifyEmail, staffChangeRefusal } from '../staff-guard';
import { hasCurrentAdminSession, lockAdminAccountTarget } from './current-session';
import { deleteStudentProgress } from './student-progress-reset';

const ADMIN_ACCESS_CHANGED = 'Seu acesso mudou. Entre novamente para continuar.';
// Contas antigas (sem versão) continuam na varredura das senhas aposentadas.
const nextCredentialVersion = sql`case when ${user.credentialVersion} is not null then gen_random_uuid() end`;

export type AccountActionState = { message: string; saved: boolean };
export type TemporaryPasswordState = AccountActionState & { password?: string };

export type NewAccountState = {
  /** Advance on each failure so the form restores the submitted values. */
  attempt: number;
  errors?: NewAccountErrors;
  values?: {
    name: string;
    email: string;
    role: string;
    access: string;
    products: string[];
    terms?: Record<string, string>;
  };
};

/**
 * Create an account, its credential and the selected manual grants in one transaction.
 * Request the invitation only after the account is committed.
 */
export async function createAccount(
  previous: NewAccountState,
  data: FormData,
): Promise<NewAccountState> {
  const admin = await requireAdmin('/admin/contas/nova');
  const actor = { userId: admin.user.id, sessionId: admin.session.id };
  const parsed = parseNewAccount(data);
  const values = {
    name: String(data.get('name') ?? ''),
    email: String(data.get('email') ?? ''),
    role: String(data.get('role') ?? 'student'),
    access: String(data.get('access') ?? 'email'),
    products: data.getAll('products').map(String),
    terms: Object.fromEntries(
      ['sll', 'loja-pronta'].flatMap((product) =>
        ['termMode', 'termDate'].map((field) => [
          `${field}-${product}`,
          String(data.get(`${field}-${product}`) ?? ''),
        ]),
      ),
    ),
  };
  const fail = (errors: NewAccountErrors): NewAccountState => ({
    attempt: previous.attempt + 1,
    errors,
    values,
  });
  if (!parsed.ok) {
    return fail(parsed.errors);
  }

  const account = parsed.account;
  if (account.password && isRetiredStudentPassword(account.password)) {
    return fail({ password: 'Escolha uma senha temporária diferente.' });
  }

  const existing = await db.query.user.findFirst({
    columns: { id: true },
    where: eq(user.email, account.email),
  });
  if (existing) {
    return fail({ email: 'Já existe uma conta com esse email.' });
  }

  const userId = randomUUID();
  try {
    const { password: passwordService } = await auth.$context;
    // Email invitations start with an unknown password until the recipient chooses one.
    const passwordHash = await passwordService.hash(
      account.password ?? randomBytes(48).toString('base64url'),
    );
    const created = await db.transaction(async (tx) => {
      if (!(await hasCurrentAdminSession(tx, actor))) {
        return 'admin_changed';
      }

      // Só um dono cria uma conta já com a função de admin.
      if (account.admin) {
        const creator = await tx.query.user.findFirst({
          columns: { email: true, emailVerified: true, role: true },
          where: eq(user.id, actor.userId),
        });
        const owners = parsePlatformOwners(env.PLATFORM_OWNER_EMAILS);
        if (!creator || staffChangeRefusal(creator, { role: 'user' }, owners, { promoting: true }))
          return 'owner_only';
      }

      const [inserted] = await tx
        .insert(user)
        .values({
          id: userId,
          email: account.email,
          name: account.name,
          role: account.admin ? 'admin' : 'user',
          emailVerified: true,
          mustChangePassword: account.access === 'password',
        })
        .onConflictDoNothing({ target: user.email })
        .returning({ id: user.id });
      if (!inserted) {
        return 'duplicate';
      }

      await tx.insert(authAccount).values({
        id: randomUUID(),
        userId,
        accountId: userId,
        providerId: 'credential',
        password: passwordHash,
      });
      for (const product of account.products) {
        const expiresAt = account.expirations[product];
        if (!expiresAt) {
          throw new Error('Validated account grant has no expiration date');
        }

        await tx.insert(studentProducts).values({ userId, product });
        await tx.insert(manualProductGrants).values({ userId, product, expiresAt });
        await tx.insert(productAccessEvents).values({
          id: randomUUID(),
          targetUserId: userId,
          actorUserId: admin.user.id,
          product,
          action: 'granted',
          reason: 'Conta criada no painel',
          expiresAt,
        });
      }

      return 'created';
    });
    if (created === 'admin_changed') {
      return fail({ form: ADMIN_ACCESS_CHANGED });
    }

    if (created === 'owner_only') {
      return fail({ form: OWNER_ONLY_STAFF_CHANGE });
    }

    if (created === 'duplicate') {
      return fail({ email: 'Já existe uma conta com esse email.' });
    }
  } catch (error) {
    reportAuthError('account creation from the admin panel', error);
    return fail({ form: 'Não foi possível criar a conta agora. Tente de novo.' });
  }

  let emailSent = true;
  if (account.access === 'email') {
    try {
      emailSent = await sendRecoveryLink(account.email, '/redefinir-senha', userId);
    } catch (error) {
      emailSent = false;
      reportAuthError('invitation for an account created from the admin panel', error);
    }
  }

  revalidateAdminOverview();
  revalidatePath('/admin/contas');
  revalidatePath('/admin');
  redirect(
    `/admin/contas/${userId}?criada=${account.access === 'password' ? 'senha' : emailSent ? 'email' : 'sem-email'}`,
  );
}

function accountId(data: FormData) {
  const id = data.get('id');
  return typeof id === 'string' && id ? id : null;
}

function refresh(id: string) {
  revalidateAdminOverview();
  revalidatePath('/admin/contas');
  revalidatePath(`/admin/contas/${id}`);
}

/** Save the account's profile, role and password change requirement. */
export async function saveAccount(
  _previous: AccountActionState,
  data: FormData,
): Promise<AccountActionState> {
  const id = accountId(data);
  const admin = await requireAdmin(id ? `/admin/contas/${id}` : '/admin/contas');
  const actor = { userId: admin.user.id, sessionId: admin.session.id };
  const edit = parseAccountEdit(data);
  if (!id || !edit) {
    return {
      message: 'Confira os campos: nome com 2 letras ou mais e um email válido.',
      saved: false,
    };
  }

  const result = await db
    .transaction(async (tx) => {
      const locked = await lockAdminAccountTarget(tx, actor, id);
      if (locked.status === 'admin_changed') {
        return { message: ADMIN_ACCESS_CHANGED, saved: false };
      }

      if (locked.status === 'missing') {
        return { message: 'Essa conta não existe mais.', saved: false };
      }

      const { target } = locked;
      const owners = parsePlatformOwners(env.PLATFORM_OWNER_EMAILS);
      const refusal = staffChangeRefusal(locked.actor, target, owners, {
        promoting: edit.admin && !hasAdminRole(target.role),
        self: id === admin.user.id,
      });
      if (refusal) return { message: refusal, saved: false };
      if (
        data.has('credentialVersion') &&
        data.get('credentialVersion') !== (target.credentialVersion ?? '')
      ) {
        return {
          message: 'O acesso desta conta mudou. Atualize a página antes de salvar.',
          saved: false,
        };
      }

      const wasAdmin = hasAdminRole(target.role);
      if (id === admin.user.id && !edit.admin && wasAdmin)
        return { message: 'Você não pode tirar a sua própria função de admin.', saved: false };

      const promoted = edit.admin && !wasAdmin;
      const emailChanged = target.email !== edit.email;
      if (promoted && emailChanged)
        return { message: 'Salve o email antes de mudar a função para admin.', saved: false };
      const taken = await tx.query.user.findFirst({
        columns: { id: true },
        where: and(eq(user.email, edit.email), ne(user.id, id)),
      });
      if (taken) return { message: 'Esse email já é de outra conta.', saved: false };

      await tx
        .update(user)
        .set({
          name: edit.name,
          preferredName: edit.preferredName,
          email: edit.email,
          role: withAdminRole(target.role, edit.admin),
          mustChangePassword: edit.mustChangePassword,
          ...(mustReverifyEmail(target, emailChanged) ? { emailVerified: false } : {}),
          ...(emailChanged && edit.admin === wasAdmin ? { credentialVersion: randomUUID() } : {}),
        })
        .where(eq(user.id, id));
      if (edit.admin !== wasAdmin) {
        await revokeAccountAccess(tx, id, promoted, wasAdmin);
      } else if (emailChanged) {
        await revokePasswordResetLinks(tx, id);
        // As sessões abertas (e as visitas que a pessoa da equipe abriu) entraram com o e-mail
        // antigo: sem encerrar, quem estava dentro seguia na conta depois da troca.
        await revokeAccountSessions(tx, id, 'credentialsChanged', isStaffRole(target.role));
      }

      if (emailChanged) {
        await revokeEmailVerificationLinks(tx, id);
      }

      // Mudanças de e-mail e de função ficam registradas (sem o e-mail em si).
      if (emailChanged || edit.admin !== wasAdmin) {
        await tx.insert(staffAuditLog).values({
          area: 'account',
          action: 'account-edit',
          actorId: actor.userId,
          targetId: id,
          detail: { emailChanged, adminBefore: wasAdmin, adminAfter: edit.admin },
        });
      }

      return {
        message: promoted
          ? 'Função de admin salva. Para entrar, a pessoa precisa criar uma senha pelo link de recuperação no email dela.'
          : 'Alterações salvas.',
        saved: true,
      };
    })
    .catch((error: unknown) => {
      const cause = error instanceof Error && error.cause ? error.cause : error;
      if (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === '23505' &&
        'constraint' in cause &&
        cause.constraint === 'user_email_unique'
      ) {
        return { message: 'Esse email já é de outra conta.', saved: false };
      }

      reportAuthError('account update from the admin panel', error);
      return { message: 'Não foi possível salvar agora. Tente de novo.', saved: false };
    });
  if (result.saved) {
    refresh(id);
  }

  return result;
}

/** Block the account and close its sessions, or restore access. */
export async function setAccountBlocked(
  _previous: AccountActionState,
  data: FormData,
): Promise<AccountActionState> {
  const id = accountId(data);
  const admin = await requireAdmin(id ? `/admin/contas/${id}` : '/admin/contas');
  const actor = { userId: admin.user.id, sessionId: admin.session.id };
  const blockedValue = data.get('blocked');
  // Require an explicit decision before changing the account's block status.
  if (blockedValue !== 'yes' && blockedValue !== 'no')
    return { message: 'Atualize a página e tente de novo.', saved: false };
  const block = blockedValue === 'yes';
  const reasonValue = data.get('reason');
  const reason = typeof reasonValue === 'string' ? reasonValue.trim() : '';
  if (!id) return { message: 'Conta não encontrada.', saved: false };
  if (id === admin.user.id) return { message: 'Você não pode bloquear a sua conta.', saved: false };
  if (block && (reason.length < 3 || reason.length > 500)) {
    return { message: 'Escreva o motivo do bloqueio (3 a 500 caracteres).', saved: false };
  }

  const updated = await db.transaction(async (tx) => {
    const locked = await lockAdminAccountTarget(tx, actor, id);
    if (locked.status !== 'ready') {
      return locked.status;
    }

    const refusal = staffChangeRefusal(
      locked.actor,
      locked.target,
      parsePlatformOwners(env.PLATFORM_OWNER_EMAILS),
      { containment: block },
    );
    if (refusal) return { refusal };

    await tx.insert(staffAuditLog).values({
      area: 'account',
      action: block ? 'account-blocked' : 'account-unblocked',
      actorId: actor.userId,
      targetId: id,
    });
    await tx
      .update(user)
      .set({
        banned: block,
        banReason: block ? reason : null,
        banExpires: null,
        ...(block ? { credentialVersion: nextCredentialVersion } : {}),
      })
      .where(eq(user.id, id));
    if (block) {
      await revokeAccountSessions(tx, id, 'blocked', true);
    }

    return 'updated';
  });
  if (typeof updated === 'object') {
    return { message: updated.refusal, saved: false };
  }

  if (updated === 'admin_changed') {
    return { message: ADMIN_ACCESS_CHANGED, saved: false };
  }

  if (updated === 'missing') {
    return { message: 'Essa conta não existe mais.', saved: false };
  }

  refresh(id);
  return {
    message: block ? 'Conta bloqueada e sessões encerradas.' : 'Conta desbloqueada.',
    saved: true,
  };
}

/** Sign the account out on every device. */
export async function endAccountSessions(
  _previous: AccountActionState,
  data: FormData,
): Promise<AccountActionState> {
  const id = accountId(data);
  const admin = await requireAdmin(id ? `/admin/contas/${id}` : '/admin/contas');
  const actor = { userId: admin.user.id, sessionId: admin.session.id };
  if (!id) return { message: 'Conta não encontrada.', saved: false };
  if (id === admin.user.id) {
    return { message: 'Para sair da sua conta, use "Sair" no menu da conta.', saved: false };
  }
  const removed = await db.transaction(async (tx) => {
    const locked = await lockAdminAccountTarget(tx, actor, id);
    if (locked.status !== 'ready') {
      return locked.status;
    }

    const refusal = staffChangeRefusal(
      locked.actor,
      locked.target,
      parsePlatformOwners(env.PLATFORM_OWNER_EMAILS),
      { containment: true },
    );
    if (refusal) return { refusal };

    await tx.insert(staffAuditLog).values({
      area: 'account',
      action: 'sessions-ended',
      actorId: actor.userId,
      targetId: id,
    });
    // Invalida logins que já conferiram a senha e ainda estão criando a sessão.
    await tx
      .update(user)
      .set({ credentialVersion: nextCredentialVersion, updatedAt: user.updatedAt })
      .where(eq(user.id, id));
    return revokeAccountSessions(tx, id, 'disconnected', true);
  });
  if (typeof removed === 'object' && removed !== null) {
    return { message: removed.refusal, saved: false };
  }

  if (removed === 'admin_changed') {
    return { message: ADMIN_ACCESS_CHANGED, saved: false };
  }

  if (removed === 'missing') {
    return { message: 'Essa conta não existe mais.', saved: false };
  }

  refresh(id);
  return {
    message: removed
      ? 'Sessões encerradas. A pessoa vai precisar entrar de novo.'
      : 'Essa conta não tinha nenhuma sessão aberta.',
    saved: removed,
  };
}

/** Apaga a loja e as aulas da aluna, pra ela começar do zero. Não dá pra desfazer. */
export async function resetStudentProgress(
  _previous: AccountActionState,
  data: FormData,
): Promise<AccountActionState> {
  const id = accountId(data);
  const admin = await requireAdmin(id ? `/admin/contas/${id}` : '/admin/contas');
  const actor = { userId: admin.user.id, sessionId: admin.session.id };
  if (!id) return { message: 'Conta não encontrada.', saved: false };

  const result = await db
    .transaction(async (tx) => {
      const locked = await lockAdminAccountTarget(tx, actor, id);
      if (locked.status !== 'ready') return locked.status;
      if (!isStudentRole(locked.target.role)) return 'not_student' as const;

      const counts = await deleteStudentProgress(tx, id);
      await tx.insert(staffAuditLog).values({
        area: 'account',
        action: 'progress-reset',
        actorId: actor.userId,
        targetId: id,
        detail: counts,
      });
      return counts;
    })
    .catch((error: unknown) => {
      reportAuthError('student progress reset from the admin panel', error);
      return 'failed' as const;
    });
  switch (result) {
    case 'admin_changed':
      return { message: ADMIN_ACCESS_CHANGED, saved: false };
    case 'missing':
      return { message: 'Essa conta não existe mais.', saved: false };
    case 'not_student':
      return { message: 'Só contas de aluna podem usar esta opção.', saved: false };
    case 'failed':
      return {
        message: 'Não deu para zerar agora e nada foi apagado. Tente de novo.',
        saved: false,
      };
  }

  refresh(id);
  return { message: progressResetMessage(result), saved: true };
}

/** Revoke the current credential so the student can reset it by email. */
export async function resetStudentPassword(
  _previous: AccountActionState,
  data: FormData,
): Promise<AccountActionState> {
  const id = accountId(data);
  const admin = await requireAdmin(id ? `/admin/contas/${id}` : '/admin/contas');
  if (!id) return { message: 'Conta não encontrada.', saved: false };

  const result = await resetStudentForEmailRecovery(id, {
    userId: admin.user.id,
    sessionId: admin.session.id,
  });
  if (result === 'admin_changed') {
    return { message: ADMIN_ACCESS_CHANGED, saved: false };
  }

  if (result === 'missing') return { message: 'Essa conta não existe mais.', saved: false };
  if (result === 'not_student') {
    return { message: 'Só contas de aluna podem usar esta opção.', saved: false };
  }
  refresh(id);
  return {
    message:
      'Senha anterior desativada. Oriente a aluna a usar “Redefinir minha senha” na tela de entrada.',
    saved: true,
  };
}

export async function generateStudentTemporaryPassword(
  _previous: TemporaryPasswordState,
  data: FormData,
): Promise<TemporaryPasswordState> {
  const id = accountId(data);
  const admin = await requireAdmin(id ? `/admin/contas/${id}` : '/admin/contas');

  if (!id) {
    return { message: 'Conta não encontrada.', saved: false };
  }

  const version = data.get('credentialVersion');

  if (typeof version !== 'string') {
    return { message: 'Atualize a página e tente de novo.', saved: false };
  }

  const result = await issueStudentTemporaryPassword(id, version || null, {
    userId: admin.user.id,
    sessionId: admin.session.id,
  }).catch((error: unknown) => {
    reportAuthError('temporary student password generation', error);
    return null;
  });

  if (!result) {
    return { message: 'Não foi possível gerar a senha temporária. Tente de novo.', saved: false };
  }

  switch (result.status) {
    case 'admin_changed':
      return { message: ADMIN_ACCESS_CHANGED, saved: false };
    case 'missing':
      return { message: 'Essa conta não existe mais.', saved: false };
    case 'not_student':
      return { message: 'Só contas de aluna podem usar esta opção.', saved: false };
    case 'unavailable':
      return { message: 'A conta precisa estar ativa e com o email confirmado.', saved: false };
    case 'changed':
      return {
        message: 'O acesso desta conta mudou. Atualize a página e tente de novo.',
        saved: false,
      };
    case 'reset':
      refresh(id);
      return { message: 'Senha temporária gerada.', saved: true, password: result.password };
  }
}
