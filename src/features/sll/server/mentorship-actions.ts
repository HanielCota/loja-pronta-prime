'use server';

import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/features/admin/server/access';
import { hasCurrentAdminSession } from '@/features/admin/server/current-session';
import { db } from '@/server/db';
import { mentorshipLessons, mentorshipLives } from '@/server/db/schema';
import {
  MENTORSHIP_LESSONS,
  MENTORSHIP_PATH,
  mentorshipLessonUrl,
  parseMentorshipLiveTime,
  youtubeWatchUrl,
  type MentorshipFormState,
} from '../mentorship';

const ADMIN_PATH = '/admin/mentoria';

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

type AdminSession = Awaited<ReturnType<typeof requireAdmin>>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function writeMentorship(
  admin: AdminSession,
  operation: 'save-lesson' | 'save-live' | 'remove-live',
  write: (tx: Transaction) => Promise<boolean>,
): Promise<MentorshipFormState> {
  let result: 'saved' | 'missing' | 'access' | 'error';
  try {
    result = await db.transaction(async (tx) => {
      const actor = { userId: admin.user.id, sessionId: admin.session.id };
      if (!(await hasCurrentAdminSession(tx, actor))) {
        return 'access';
      }

      return (await write(tx)) ? 'saved' : 'missing';
    });
  } catch (error) {
    console.error('[mentorship] Could not save a change.', {
      operation,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    result = 'error';
  }

  if (result === 'access') {
    return { saved: false, message: 'Seu acesso mudou. Entre novamente para continuar.' };
  }

  if (result === 'missing') {
    return {
      saved: false,
      message: 'Esta live já foi removida. Atualize a agenda e tente novamente.',
    };
  }

  if (result === 'error') {
    return { saved: false, message: 'Não foi possível salvar a alteração. Tente novamente.' };
  }

  revalidatePath(MENTORSHIP_PATH);
  revalidatePath(ADMIN_PATH);
  return { saved: true, message: 'Mentoria atualizada.' };
}

export async function saveMentorshipLesson(
  slot: number,
  _previous: MentorshipFormState,
  form: FormData,
): Promise<MentorshipFormState> {
  const admin = await requireAdmin(ADMIN_PATH);
  const title = text(form, 'title');
  const link = text(form, 'video');
  const videoUrl = mentorshipLessonUrl(link);
  if (
    !Number.isInteger(slot) ||
    !MENTORSHIP_LESSONS[slot] ||
    !title ||
    title.length > 120 ||
    (link && !videoUrl)
  ) {
    return {
      saved: false,
      message: 'Confira o título e use um link do YouTube ou do Panda.',
      values: { title, video: link },
    };
  }

  const values = { title, videoUrl: videoUrl ?? '' };
  const result = await writeMentorship(admin, 'save-lesson', async (tx) => {
    await tx
      .insert(mentorshipLessons)
      .values({ slot, ...values })
      .onConflictDoUpdate({ target: mentorshipLessons.slot, set: values });
    return true;
  });
  return result.saved ? result : { ...result, values: { title, video: link } };
}

export async function saveMentorshipLive(
  id: string | null,
  _previous: MentorshipFormState,
  form: FormData,
): Promise<MentorshipFormState> {
  const admin = await requireAdmin(ADMIN_PATH);
  const title = text(form, 'title');
  const time = text(form, 'startsAt');
  const startsAt = parseMentorshipLiveTime(time);
  const live = text(form, 'live');
  const recording = text(form, 'recording');
  const liveUrl = youtubeWatchUrl(live);
  const recordingUrl = youtubeWatchUrl(recording);
  const valuesOnError = { title, startsAt: time, live, recording };
  if (
    (id !== null && !z.uuid().safeParse(id).success) ||
    !title ||
    title.length > 120 ||
    !startsAt ||
    (live && !liveUrl) ||
    (recording && !recordingUrl)
  ) {
    return {
      saved: false,
      message: 'Confira o título, a data e o horário de Brasília. Use links do YouTube.',
      values: valuesOnError,
    };
  }

  const values = { title, startsAt, liveUrl, recordingUrl };
  const result = await writeMentorship(admin, 'save-live', async (tx) => {
    if (id === null) {
      await tx.insert(mentorshipLives).values(values);
      return true;
    }

    const [updated] = await tx
      .update(mentorshipLives)
      .set(values)
      .where(eq(mentorshipLives.id, id))
      .returning({ id: mentorshipLives.id });
    return Boolean(updated);
  });
  return result.saved ? result : { ...result, values: valuesOnError };
}

export async function removeMentorshipLive(id: string) {
  const admin = await requireAdmin(ADMIN_PATH);
  if (!z.uuid().safeParse(id).success) {
    redirect(`${ADMIN_PATH}?resultado=removida`);
  }

  const result = await writeMentorship(admin, 'remove-live', async (tx) => {
    const [removed] = await tx
      .delete(mentorshipLives)
      .where(eq(mentorshipLives.id, id))
      .returning({ id: mentorshipLives.id });
    return Boolean(removed);
  });
  redirect(`${ADMIN_PATH}?resultado=${result.saved ? 'salvo' : 'erro'}#mentorship-calendar-editor`);
}
