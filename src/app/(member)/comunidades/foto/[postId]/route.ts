import { and, eq, isNotNull } from 'drizzle-orm';
import { hasAdminRole } from '@/features/admin/access';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { COMMUNITY_PHOTO_MAX_BYTES, communityPhotoKey } from '@/features/community/photo';
import { rowParam } from '@/features/community/model';
import { db } from '@/server/db';
import { communityPosts } from '@/server/db/schema';
import { privateImageResponse } from '@/server/storage/private-image';

/** Sem cache também no "não encontrado": a foto some quando a publicação é removida. */
function notFound() {
  return new Response('Não encontrado', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * A foto de uma publicação, com a mesma regra do mural: a autora vê a própria, e a equipe
 * (fora do "Entrar como aluna") vê todas. A versão na URL tem que ser a foto atual.
 */
export async function GET(request: Request, { params }: { params: Promise<{ postId: string }> }) {
  const session = await getActiveSession();
  if (!session || needsFirstPassword(session.user)) return notFound();
  const postId = rowParam((await params).postId);
  const version = new URL(request.url).searchParams.get('v');
  if (!postId || !version) return notFound();

  const canModerate = !session.session.impersonatedBy && hasAdminRole(session.user.role);
  const [post] = await db
    .select({ authorId: communityPosts.authorId, photoId: communityPosts.photoId })
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        isNotNull(communityPosts.body),
        canModerate ? undefined : eq(communityPosts.authorId, session.user.id),
      ),
    );
  if (!post?.photoId || post.photoId !== version) return notFound();

  // Lê com teto de bytes e de tempo: um bucket lento não segura a conexão da aluna.
  return privateImageResponse(request, communityPhotoKey(post.authorId, post.photoId), {
    type: 'image/webp',
    maxBytes: COMMUNITY_PHOTO_MAX_BYTES,
    missing: notFound,
  });
}
