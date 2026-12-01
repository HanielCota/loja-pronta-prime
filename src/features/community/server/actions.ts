'use server';

import { and, eq, isNotNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { db } from '@/server/db';
import { communityPosts } from '@/server/db/schema';
import { COMMUNITY_PATH, COMMUNITY_POST_MAX_LENGTH, type CommunityPostState } from '../model';
import { requireCommunityAccess } from './access';

const postBody = z.string().trim().min(1).max(COMMUNITY_POST_MAX_LENGTH);

export async function publishCommunityPost(
  _previous: CommunityPostState,
  form: FormData,
): Promise<CommunityPostState> {
  return runAsStudent('publishCommunityPost', async () => {
    const { session } = await requireCommunityAccess();
    const authorId = session.user.id;
    const request = z.uuid().safeParse(form.get('submissionId'));
    const value = form.get('body');
    const body = postBody.safeParse(value);
    const draft = {
      submissionId: request.success ? request.data : crypto.randomUUID(),
      body: typeof value === 'string' ? value.slice(0, COMMUNITY_POST_MAX_LENGTH) : '',
    };

    if (!request.success) {
      return { ...draft, error: 'Não foi possível publicar agora. Tente de novo.' };
    }

    if (!body.success || body.data.includes('\0')) {
      return {
        ...draft,
        fieldInvalid: true,
        error: 'Escreva uma publicação com até 2.000 caracteres.',
      };
    }

    if (!(await consumeAttempt('communityPostPerUser', authorId))) {
      return { ...draft, error: 'Aguarde um minuto para publicar de novo.' };
    }

    try {
      const [created] = await db
        .insert(communityPosts)
        .values({ authorId, submissionId: request.data, body: body.data })
        .onConflictDoNothing({ target: [communityPosts.authorId, communityPosts.submissionId] })
        .returning({ id: communityPosts.id });

      if (!created) {
        const [previous] = await db
          .select({ body: communityPosts.body })
          .from(communityPosts)
          .where(
            and(
              eq(communityPosts.authorId, authorId),
              eq(communityPosts.submissionId, request.data),
            ),
          );

        if (previous?.body !== body.data) {
          return {
            ...draft,
            submissionId: crypto.randomUUID(),
            error: 'O texto está salvo no campo. Toque em Publicar para tentar de novo.',
          };
        }
      }
    } catch (error) {
      console.error('[community] Post creation failed', {
        error: error instanceof Error ? error.name : 'Unknown error',
      });

      return { ...draft, error: 'Não foi possível publicar agora. Tente de novo.' };
    }

    revalidatePath(COMMUNITY_PATH);
    return { submissionId: crypto.randomUUID(), body: '', published: true };
  });
}

export async function removeCommunityPost(postId: number): Promise<void> {
  return runAsStudent('removeCommunityPost', async () => {
    const { session, canModerate } = await requireCommunityAccess();
    const id = z.int32().positive().safeParse(postId);

    if (!id.success) {
      return;
    }

    const removed = await db
      .update(communityPosts)
      .set({ body: null })
      .where(
        and(
          eq(communityPosts.id, id.data),
          isNotNull(communityPosts.body),
          canModerate ? undefined : eq(communityPosts.authorId, session.user.id),
        ),
      )
      .returning({ id: communityPosts.id })
      .catch((error: unknown) => {
        console.error('[community] Post removal failed', {
          error: error instanceof Error ? error.name : 'Unknown error',
        });

        redirect(`${COMMUNITY_PATH}?resultado=erro-remocao#publicacoes`);
      });

    if (removed.length) {
      revalidatePath(COMMUNITY_PATH);
      redirect(`${COMMUNITY_PATH}?resultado=removida#publicacoes`);
    }
  });
}
