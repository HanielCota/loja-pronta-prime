import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { communityPosts, user } from '@/server/db/schema';

const PAGE_SIZE = 20;

export async function readCommunityFeed(before: number | undefined) {
  const rows = await db
    .select({
      id: communityPosts.id,
      authorId: communityPosts.authorId,
      name: user.name,
      preferredName: user.preferredName,
      body: sql<string>`${communityPosts.body}`,
      createdAt: communityPosts.createdAt,
    })
    .from(communityPosts)
    .innerJoin(user, eq(communityPosts.authorId, user.id))
    .where(
      and(
        isNotNull(communityPosts.body),
        before === undefined ? undefined : lt(communityPosts.id, before),
      ),
    )
    .orderBy(desc(communityPosts.id))
    .limit(PAGE_SIZE + 1);

  const posts = rows.slice(0, PAGE_SIZE);
  return { posts, nextCursor: rows.length > PAGE_SIZE ? posts.at(-1)?.id : undefined };
}
