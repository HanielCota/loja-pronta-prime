import { and, asc, count, desc, eq, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { hasAdminRole } from '@/features/admin/access';
import { db } from '@/server/db';
import { communityComments, communityPostLikes, communityPosts, user } from '@/server/db/schema';
import { COMMUNITY_COMMENT_PREVIEW } from '../model';

const PAGE_SIZE = 20;

/**
 * Uma página do mural: as publicações, as curtidas (e se quem vê já curtiu), o total de
 * comentários e os últimos comentários de cada uma. `expandedPostId` traz todos os comentários
 * daquela publicação, para o “Ver todos”.
 *
 * O mural é privado: cada aluna lê só as próprias publicações (e a conversa nelas com a equipe).
 * Só quem modera (`seeAll`) lê as publicações de todas.
 */
export async function readCommunityFeed(
  before: number | undefined,
  viewerId: string,
  { seeAll, expandedPostId }: { seeAll: boolean; expandedPostId?: number | undefined },
) {
  const rows = await db
    .select({
      id: communityPosts.id,
      authorId: communityPosts.authorId,
      name: user.name,
      preferredName: user.preferredName,
      role: user.role,
      body: sql<string>`${communityPosts.body}`,
      photoId: communityPosts.photoId,
      photoWidth: communityPosts.photoWidth,
      photoHeight: communityPosts.photoHeight,
      createdAt: communityPosts.createdAt,
    })
    .from(communityPosts)
    .innerJoin(user, eq(communityPosts.authorId, user.id))
    .where(
      and(
        isNotNull(communityPosts.body),
        seeAll ? undefined : eq(communityPosts.authorId, viewerId),
        before === undefined ? undefined : lt(communityPosts.id, before),
      ),
    )
    .orderBy(desc(communityPosts.id))
    .limit(PAGE_SIZE + 1);

  const page = rows.slice(0, PAGE_SIZE);
  const nextCursor = rows.length > PAGE_SIZE ? page.at(-1)?.id : undefined;
  const ids = page.map((post) => post.id);

  // A hora da leitura: o “há 2 horas” de todos os cartões conta a partir do mesmo instante.
  const now = new Date();

  if (!ids.length) {
    return { posts: [], nextCursor, now };
  }

  // Numera os comentários de cada publicação do mais novo para o mais antigo: só os primeiros
  // vêm, a não ser na publicação aberta em “Ver todos”.
  const ranked = db
    .select({
      id: communityComments.id,
      postId: communityComments.postId,
      authorId: communityComments.authorId,
      name: user.name,
      preferredName: user.preferredName,
      role: user.role,
      body: sql<string>`${communityComments.body}`.as('body'),
      createdAt: communityComments.createdAt,
      position:
        sql<number>`row_number() over (partition by ${communityComments.postId} order by ${communityComments.id} desc)`.as(
          'position',
        ),
    })
    .from(communityComments)
    .innerJoin(user, eq(communityComments.authorId, user.id))
    .where(and(isNotNull(communityComments.body), inArray(communityComments.postId, ids)))
    .as('ranked');

  const [likes, commentCounts, comments] = await Promise.all([
    db
      .select({
        postId: communityPostLikes.postId,
        total: count(),
        mine: sql<boolean>`bool_or(${communityPostLikes.userId} = ${viewerId})`,
      })
      .from(communityPostLikes)
      .where(inArray(communityPostLikes.postId, ids))
      .groupBy(communityPostLikes.postId),
    db
      .select({ postId: communityComments.postId, total: count() })
      .from(communityComments)
      .where(and(isNotNull(communityComments.body), inArray(communityComments.postId, ids)))
      .groupBy(communityComments.postId),
    db
      .select()
      .from(ranked)
      .where(
        or(
          lte(ranked.position, COMMUNITY_COMMENT_PREVIEW),
          expandedPostId === undefined ? undefined : eq(ranked.postId, expandedPostId),
        ),
      )
      .orderBy(asc(ranked.id)),
  ]);

  const likesByPost = new Map(likes.map((like) => [like.postId, like]));
  const countsByPost = new Map(commentCounts.map((item) => [item.postId, item.total]));

  return {
    nextCursor,
    now,
    // `isTeam` marca quem modera (a equipe), para a resposta dela se destacar na conversa.
    posts: page.map(({ role, ...post }) => ({
      ...post,
      isTeam: hasAdminRole(role),
      likeCount: likesByPost.get(post.id)?.total ?? 0,
      likedByViewer: likesByPost.get(post.id)?.mine ?? false,
      commentCount: countsByPost.get(post.id) ?? 0,
      comments: comments
        .filter((comment) => comment.postId === post.id)
        .map(({ role: commentRole, ...comment }) => ({
          ...comment,
          isTeam: hasAdminRole(commentRole),
        })),
    })),
  };
}
