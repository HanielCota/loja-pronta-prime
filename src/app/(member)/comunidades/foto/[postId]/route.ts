import { and, eq, isNotNull } from 'drizzle-orm';
import { hasAdminRole } from '@/features/admin/access';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { communityPhotoKey } from '@/features/community/photo';
import { rowParam } from '@/features/community/model';
import { VERSIONED_PRIVATE_IMAGE_CACHE } from '@/lib/storage-version';
import { db } from '@/server/db';
import { communityPosts } from '@/server/db/schema';
import { storage } from '@/server/storage';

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

  const bytes = await storage().get(communityPhotoKey(post.authorId, post.photoId));
  if (!bytes) return notFound();
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'image/webp',
      // Cada foto tem o próprio id no endereço: a imagem guardada nunca vira outra.
      'Cache-Control': VERSIONED_PRIVATE_IMAGE_CACHE,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
