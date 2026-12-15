'use server';

import { and, eq, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { db } from '@/server/db';
import { communityComments, communityPostLikes, communityPosts } from '@/server/db/schema';
import { COMMUNITY_COMMENT_MAX_LENGTH, COMMUNITY_POST_MAX_LENGTH } from '@/lib/community-limits';
import {
  COMMUNITY_PATHS,
  communityPath,
  type CommunityCommentState,
  type CommunityPostState,
} from '../model';
import { storage } from '@/server/storage';
import { COMMUNITY_PHOTO_MAX_BYTES, communityPhotoKey } from '../photo';
import { requireCommunityAccess } from './access';
import { normalizeCommunityPhoto, type CommunityPhoto } from './photo-image';

const postBody = z.string().trim().min(1).max(COMMUNITY_POST_MAX_LENGTH);
const commentBody = z.string().trim().min(1).max(COMMUNITY_COMMENT_MAX_LENGTH);
const rowId = z.int32().positive();

/** Falhar ao limpar o bucket não pode virar erro na tela: a publicação já foi tratada. */
async function removePhotoFile(authorId: string, photoId: string) {
  try {
    await storage().remove(communityPhotoKey(authorId, photoId));
  } catch (error) {
    console.error('[community] Photo removal failed', {
      error: error instanceof Error ? error.name : 'Unknown error',
    });
  }
}

/** O mural aparece em dois endereços (área geral e SLL): os dois precisam da versão nova. */
function refreshFeeds() {
  for (const path of COMMUNITY_PATHS) revalidatePath(path);
}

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
    const selected = form.get('photo');
    const file = selected instanceof File && selected.size ? selected : null;
    const draft = {
      submissionId: request.success ? request.data : crypto.randomUUID(),
      body: typeof value === 'string' ? value.slice(0, COMMUNITY_POST_MAX_LENGTH) : '',
    };
    // A foto escolhida não volta no campo depois de um erro: o aviso pede para escolher de novo.
    const again = file ? ' Escolha a foto de novo antes de publicar.' : '';

    if (!request.success) {
      return { ...draft, error: `Não foi possível publicar agora. Tente de novo.${again}` };
    }

    if (!body.success || body.data.includes('\0')) {
      return {
        ...draft,
        fieldInvalid: true,
        error: `Escreva uma publicação com até 2.000 caracteres.${again}`,
      };
    }

    if (file && file.size > COMMUNITY_PHOTO_MAX_BYTES) {
      return { ...draft, photoInvalid: true, error: 'Escolha uma foto de até 5 MB.' };
    }

    if (!(await consumeAttempt('communityPostPerUser', authorId))) {
      return { ...draft, error: `Aguarde um minuto para publicar de novo.${again}` };
    }

    let photo: (CommunityPhoto & { id: string }) | null = null;
    if (file) {
      const normalized = await normalizeCommunityPhoto(new Uint8Array(await file.arrayBuffer()));
      if (!normalized) {
        return {
          ...draft,
          photoInvalid: true,
          error: 'Não deu pra abrir essa foto. Escolha uma imagem JPG, PNG ou WebP.',
        };
      }
      photo = { ...normalized, id: crypto.randomUUID() };
    }

    const failed = { ...draft, error: `Não foi possível publicar agora. Tente de novo.${again}` };
    if (photo) {
      try {
        await storage().put(communityPhotoKey(authorId, photo.id), photo.bytes, 'image/webp');
      } catch {
        await removePhotoFile(authorId, photo.id);
        return failed;
      }
    }

    let saved;
    try {
      [saved] = await db
        .insert(communityPosts)
        .values({
          authorId,
          submissionId: request.data,
          body: body.data,
          photoId: photo?.id ?? null,
          photoWidth: photo?.width ?? null,
          photoHeight: photo?.height ?? null,
        })
        .onConflictDoNothing({ target: [communityPosts.authorId, communityPosts.submissionId] })
        .returning({ body: communityPosts.body, photoId: communityPosts.photoId });
    } catch (error) {
      console.error('[community] Post creation failed', {
        error: error instanceof Error ? error.name : 'Unknown error',
      });
    }

    if (!saved) {
      // Uma queda depois do commit e um reenvio têm a mesma prova: a publicação dessa autora.
      // Se a consulta também falhar, preservar o arquivo até conseguir conferir a referência.
      const previous = await db
        .select({ body: communityPosts.body, photoId: communityPosts.photoId })
        .from(communityPosts)
        .where(
          and(eq(communityPosts.authorId, authorId), eq(communityPosts.submissionId, request.data)),
        )
        .catch(() => null);
      if (!previous) return failed;
      [saved] = previous;
      if (photo && saved?.photoId !== photo.id) await removePhotoFile(authorId, photo.id);
      if (!saved) return failed;
      if (saved.body !== body.data || Boolean(saved.photoId) !== Boolean(photo)) {
        return {
          ...draft,
          submissionId: crypto.randomUUID(),
          error: `O texto está salvo no campo. Toque em Publicar para tentar de novo.${again}`,
        };
      }
    }

    refreshFeeds();
    return { submissionId: crypto.randomUUID(), body: '', published: true };
  });
}

export async function removeCommunityPost(postId: number, returnTo: string): Promise<void> {
  return runAsStudent('removeCommunityPost', async () => {
    const { session, canModerate } = await requireCommunityAccess();
    const id = z.int32().positive().safeParse(postId);

    if (!id.success) {
      return;
    }

    // Remover leva a foto junto: a linha antiga diz qual arquivo sai do bucket logo depois.
    const previous = alias(communityPosts, 'previous');
    const removed = await db
      .update(communityPosts)
      .set({ body: null, photoId: null, photoWidth: null, photoHeight: null })
      .from(previous)
      .where(
        and(
          eq(previous.id, communityPosts.id),
          eq(communityPosts.id, id.data),
          isNotNull(communityPosts.body),
          canModerate ? undefined : eq(communityPosts.authorId, session.user.id),
        ),
      )
      .returning({
        id: communityPosts.id,
        authorId: communityPosts.authorId,
        photoId: previous.photoId,
      })
      .catch((error: unknown) => {
        console.error('[community] Post removal failed', {
          error: error instanceof Error ? error.name : 'Unknown error',
        });

        redirect(`${communityPath(returnTo)}?resultado=erro-remocao#publicacoes`);
      });

    if (removed[0]) {
      const { authorId, photoId } = removed[0];
      if (photoId) await removePhotoFile(authorId, photoId);
      refreshFeeds();
      redirect(`${communityPath(returnTo)}?resultado=removida#publicacoes`);
    }
  });
}

/**
 * A publicação está no mural de quem pede (não foi removida e é dela, ou quem pede modera). A
 * mesma regra da leitura: uma aluna não curte nem comenta o que não pode ver.
 */
async function isVisiblePost(postId: number, viewerId: string, canModerate: boolean) {
  const [post] = await db
    .select({ id: communityPosts.id })
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        isNotNull(communityPosts.body),
        canModerate ? undefined : eq(communityPosts.authorId, viewerId),
      ),
    );
  return Boolean(post);
}

/** Curtir ou desfazer a curtida. Funciona como formulário comum, sem JavaScript. */
export async function toggleCommunityLike(postId: number, returnTo: string): Promise<void> {
  return runAsStudent('toggleCommunityLike', async () => {
    const { session, canModerate } = await requireCommunityAccess();
    const userId = session.user.id;
    const id = rowId.safeParse(postId);

    if (!id.success) {
      return;
    }

    if (!(await consumeAttempt('communityLikePerUser', userId))) {
      redirect(`${communityPath(returnTo)}?resultado=curtida-limite#publicacao-${id.data}`);
    }

    try {
      if (!(await isVisiblePost(id.data, userId, canModerate))) return;
      const removed = await db
        .delete(communityPostLikes)
        .where(and(eq(communityPostLikes.postId, id.data), eq(communityPostLikes.userId, userId)))
        .returning({ postId: communityPostLikes.postId });

      if (!removed.length) {
        await db
          .insert(communityPostLikes)
          .values({ postId: id.data, userId })
          .onConflictDoNothing();
      }
    } catch (error) {
      console.error('[community] Like toggle failed', {
        error: error instanceof Error ? error.name : 'Unknown error',
      });
      redirect(`${communityPath(returnTo)}?resultado=erro-curtida#publicacao-${id.data}`);
    }

    refreshFeeds();
  });
}

export async function publishCommunityComment(
  postId: number,
  _previous: CommunityCommentState,
  form: FormData,
): Promise<CommunityCommentState> {
  return runAsStudent('publishCommunityComment', async () => {
    const { session, canModerate } = await requireCommunityAccess();
    const authorId = session.user.id;
    const post = rowId.safeParse(postId);
    const request = z.uuid().safeParse(form.get('submissionId'));
    const value = form.get('body');
    const body = commentBody.safeParse(value);
    const draft = {
      submissionId: request.success ? request.data : crypto.randomUUID(),
      body: typeof value === 'string' ? value.slice(0, COMMUNITY_COMMENT_MAX_LENGTH) : '',
    };

    if (!post.success || !request.success) {
      return { ...draft, error: 'Não foi possível comentar agora. Tente de novo.' };
    }

    if (!body.success || body.data.includes('\0')) {
      return {
        ...draft,
        fieldInvalid: true,
        error: 'Escreva um comentário com até 1.000 caracteres.',
      };
    }

    if (!(await consumeAttempt('communityCommentPerUser', authorId))) {
      return { ...draft, error: 'Aguarde um minuto para comentar de novo.' };
    }

    try {
      if (!(await isVisiblePost(post.data, authorId, canModerate))) {
        return { ...draft, error: 'Esta publicação não está mais disponível.' };
      }

      // A mesma chave de envio não cria o comentário duas vezes (duplo clique ou reenvio).
      const [created] = await db
        .insert(communityComments)
        .values({ postId: post.data, authorId, submissionId: request.data, body: body.data })
        .onConflictDoNothing({
          target: [communityComments.authorId, communityComments.submissionId],
        })
        .returning({ id: communityComments.id });

      if (!created) {
        // A chave já foi usada: se o texto mudou desde então, ele não foi salvo. Uma chave nova
        // deixa a aluna enviar de novo sem perder o que escreveu.
        const [previous] = await db
          .select({ body: communityComments.body })
          .from(communityComments)
          .where(
            and(
              eq(communityComments.authorId, authorId),
              eq(communityComments.submissionId, request.data),
            ),
          );

        if (previous?.body !== body.data) {
          return {
            ...draft,
            submissionId: crypto.randomUUID(),
            error: 'O texto está salvo no campo. Toque em enviar para tentar de novo.',
          };
        }
      }
    } catch (error) {
      console.error('[community] Comment creation failed', {
        error: error instanceof Error ? error.name : 'Unknown error',
      });

      return { ...draft, error: 'Não foi possível comentar agora. Tente de novo.' };
    }

    refreshFeeds();
    return { submissionId: crypto.randomUUID(), body: '', published: true };
  });
}

export async function removeCommunityComment(commentId: number, returnTo: string): Promise<void> {
  return runAsStudent('removeCommunityComment', async () => {
    const { session, canModerate } = await requireCommunityAccess();
    const id = rowId.safeParse(commentId);

    if (!id.success) {
      return;
    }

    const removed = await db
      .update(communityComments)
      .set({ body: null })
      .where(
        and(
          eq(communityComments.id, id.data),
          isNotNull(communityComments.body),
          canModerate ? undefined : eq(communityComments.authorId, session.user.id),
        ),
      )
      .returning({ postId: communityComments.postId })
      .catch((error: unknown) => {
        console.error('[community] Comment removal failed', {
          error: error instanceof Error ? error.name : 'Unknown error',
        });

        redirect(`${communityPath(returnTo)}?resultado=erro-comentario#publicacoes`);
      });

    if (removed[0]) {
      refreshFeeds();
      redirect(
        `${communityPath(returnTo)}?resultado=comentario-removido#publicacao-${removed[0].postId}`,
      );
    }
  });
}
