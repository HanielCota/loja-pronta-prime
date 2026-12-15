'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { parseWithZod } from '@conform-to/zod/v4';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { refresh } from 'next/cache';
import { PROFILE_PHOTO_MAX_BYTES } from '@/config/profile-photo';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { reportAuthError } from '@/server/auth/report-error';
import { revokeSessions } from '@/server/auth/session-revocation';
import { db } from '@/server/db';
import { session as sessionTable, user } from '@/server/db/schema';
import { storage } from '@/server/storage';
import { profilePhotoId, profilePhotoKey, profilePhotoUrl } from '@/lib/profile-photo';
import { changePasswordSchema, profileNameSchema } from '../schemas';
import { changeOwnPassword } from './password';
import { normalizeProfilePhoto } from './profile-photo-image';
import { getActiveSession, invalidateSessionRead, needsFirstPassword } from './session';
import { HIDDEN_FIELDS, reject, type FormResult } from './submission';

export type ProfileResult = { submission?: FormResult; saved?: boolean } | undefined;
export type ProfilePhotoResult = { error?: string; saved?: boolean; removed?: boolean } | undefined;

/** Profile changes require an active personal session and a permanent password. */
async function profileSession() {
  const session = await getActiveSession();
  if (!session || session.session.impersonatedBy || needsFirstPassword(session.user)) {
    return null;
  }

  return session;
}

/** Cleanup failure must not turn a committed change into a failed update. */
async function removePhotoFile(userId: string, id: string) {
  try {
    await storage().remove(profilePhotoKey(userId, id));
  } catch (error) {
    reportAuthError('profile photo removal from storage', error);
  }
}

/** Upload, replace, or remove the photo of the authenticated account. */
export async function updateProfilePhoto(
  _state: ProfilePhotoResult,
  formData: FormData,
): Promise<ProfilePhotoResult> {
  return runAsStudent('updateProfilePhoto', async () => {
    let newId: string | null = null;
    let userId: string | undefined;
    let oldImage: string | null;
    let mayHaveCommitted = false;
    const removed = formData.get('intent') === 'remove';
    try {
      const session = await profileSession();
      if (!session) {
        return { error: 'Entre na sua conta de novo pra mudar a foto.' };
      }

      userId = session.user.id;
      if (!(await consumeAttempt('profilePhotoPerUser', userId))) {
        return { error: 'Você tentou várias vezes. Espere um minuto e tente de novo.' };
      }

      if (!removed) {
        const file = formData.get('photo');
        if (!(file instanceof File) || !file.size) {
          return { error: 'Escolha uma foto pra enviar.' };
        }

        if (file.size > PROFILE_PHOTO_MAX_BYTES) {
          return { error: 'Escolha uma foto de até 5 MB.' };
        }

        const photo = await normalizeProfilePhoto(new Uint8Array(await file.arrayBuffer()));
        if (!photo) {
          return { error: 'Não deu pra abrir essa foto. Escolha uma imagem JPG, PNG ou WebP.' };
        }

        newId = crypto.randomUUID();
        await storage().put(profilePhotoKey(userId, newId), photo, 'image/webp');
      }

      const image = newId ? profilePhotoUrl(newId) : null;
      const ownerId = userId;
      // The account lock identifies the actual predecessor even when multiple requests upload.
      const previous = await db.transaction(async (tx) => {
        const [account] = await tx
          .select({
            image: user.image,
            banned: user.banned,
            mustChangePassword: user.mustChangePassword,
          })
          .from(user)
          .where(eq(user.id, ownerId))
          .for('update');
        if (!account || account.banned || needsFirstPassword(account)) {
          return undefined;
        }

        const [active] = await tx
          .select({ id: sessionTable.id })
          .from(sessionTable)
          .where(
            and(
              eq(sessionTable.id, session.session.id),
              eq(sessionTable.userId, ownerId),
              gt(sessionTable.expiresAt, new Date()),
            ),
          )
          .for('update');
        if (!active) {
          return undefined;
        }

        await tx.update(user).set({ image, updatedAt: new Date() }).where(eq(user.id, ownerId));
        // The database may commit even when the client loses the acknowledgement.
        mayHaveCommitted = true;
        return account.image;
      });
      if (previous === undefined) {
        if (newId) {
          await removePhotoFile(ownerId, newId);
        }

        return { error: 'Entre na sua conta de novo pra mudar a foto.' };
      }

      oldImage = previous;
    } catch (error) {
      if (userId && newId && !mayHaveCommitted) {
        await removePhotoFile(userId, newId);
      }

      reportAuthError('profile photo update', error);
      return { error: 'Não deu pra salvar a foto agora. Tente de novo.' };
    }

    const oldId = profilePhotoId(oldImage);
    if (oldId) {
      await removePhotoFile(userId, oldId);
    }

    // A foto aparece no menu de todas as telas. refresh() atualiza só a tela de quem trocou:
    // revalidatePath('/', 'layout') expirava o cache de conteúdo de todas as alunas.
    await invalidateSessionRead();
    refresh();
    return { saved: true, removed };
  });
}

/**
 * Como ela quer ser chamada, nas saudações. Fica à parte do nome completo da compra, que não muda.
 */
export async function updateName(
  _state: ProfileResult,
  formData: FormData,
): Promise<ProfileResult> {
  return runAsStudent('updateName', async () => {
    const submission = parseWithZod(formData, { schema: profileNameSchema });
    if (submission.status !== 'success') return { submission: submission.reply() };

    let session: Awaited<ReturnType<typeof profileSession>>;
    try {
      session = await profileSession();
    } catch (error) {
      reportAuthError('profile session lookup', error);
      return { submission: reject(submission, 'unknown') };
    }
    if (!session) return { submission: reject(submission, 'session_expired') };

    const userId = session.user.id;
    if (!(await consumeAttempt('profileNamePerUser', userId))) {
      return { submission: reject(submission, 'rate_limited') };
    }

    try {
      await db
        .update(user)
        .set({ preferredName: submission.value.name, updatedAt: new Date() })
        .where(eq(user.id, userId));
    } catch (error) {
      reportAuthError('profile name update', error);
      return { submission: reject(submission, 'unknown') };
    }

    // O nome aparece na saudação das telas de dentro (refresh(), pelo mesmo motivo da foto).
    await invalidateSessionRead();
    refresh();
    return { submission: submission.reply(), saved: true };
  });
}

/**
 * Trocar a senha pedindo a atual. As outras sessões (outro celular, um computador emprestado)
 * terminam na mesma transação; esta continua a mesma para preservar o aviso de sucesso.
 */
export async function changePassword(
  _state: ProfileResult,
  formData: FormData,
): Promise<ProfileResult> {
  return runAsStudent('changePassword', async () => {
    const submission = parseWithZod(formData, { schema: changePasswordSchema });
    if (submission.status !== 'success') {
      return { submission: submission.reply({ hideFields: HIDDEN_FIELDS }) };
    }

    let session: Awaited<ReturnType<typeof profileSession>>;
    try {
      session = await profileSession();
    } catch (error) {
      reportAuthError('profile session lookup', error);
      return { submission: reject(submission, 'unknown') };
    }
    if (!session) return { submission: reject(submission, 'session_expired') };

    if (!(await consumeAttempt('changePasswordPerUser', session.user.id))) {
      return { submission: reject(submission, 'rate_limited') };
    }

    const { currentPassword, password } = submission.value;
    if (currentPassword === password)
      return { submission: reject(submission, 'unchanged_password') };

    try {
      const failure = await changeOwnPassword(
        session.user.id,
        session.session.token,
        currentPassword,
        password,
      );
      if (failure) return { submission: reject(submission, failure) };
    } catch (error) {
      reportAuthError('profile password change', error);
      return { submission: reject(submission, 'unknown') };
    }

    // Sem os valores de volta: os campos de senha ficam vazios depois de salvar.
    return { submission: submission.reply({ resetForm: true }), saved: true };
  });
}

/**
 * Sair dos outros aparelhos (um celular perdido, um computador emprestado): encerra todas as
 * sessões dela menos esta, e as visitas que ela abriu como equipe. Formulário de verdade,
 * funciona sem JavaScript; a lista se atualiza na volta.
 */
export async function signOutOtherDevices(): Promise<void> {
  return runAsStudent('signOutOtherDevices', async () => {
    let current: Awaited<ReturnType<typeof profileSession>>;
    try {
      current = await profileSession();
    } catch (error) {
      reportAuthError('profile session lookup', error);
      return;
    }
    if (!current) {
      return;
    }

    try {
      await db.transaction(async (tx) => {
        const [owner] = await tx
          .select({ banned: user.banned, mustChangePassword: user.mustChangePassword })
          .from(user)
          .where(eq(user.id, current.user.id))
          .for('no key update');
        if (!owner || owner.banned || needsFirstPassword(owner)) {
          return;
        }

        const [active] = await tx
          .select({ id: sessionTable.id })
          .from(sessionTable)
          .where(
            and(
              eq(sessionTable.id, current.session.id),
              eq(sessionTable.userId, current.user.id),
              isNull(sessionTable.impersonatedBy),
              gt(sessionTable.expiresAt, sql`clock_timestamp() at time zone 'UTC'`),
            ),
          )
          .for('update');
        if (!active) {
          return;
        }

        await revokeSessions(
          tx,
          sql`(${sessionTable.userId} = ${current.user.id} and ${sessionTable.id} <> ${active.id})
            or ${sessionTable.impersonatedBy} = ${current.user.id}`,
          'disconnected',
        );
      });
    } catch (error) {
      reportAuthError('sign-out from other devices', error);
      return;
    }

    // A lista de aparelhos é só dela: refresh(), pelo mesmo motivo da foto.
    refresh();
  });
}
