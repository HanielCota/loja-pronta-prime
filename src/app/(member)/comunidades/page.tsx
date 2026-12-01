import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { CommunityFeedRefresh } from '@/features/community/components/community-feed-refresh';
import { CommunityPostForm } from '@/features/community/components/community-post-form';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { requireCommunityAccess } from '@/features/community/server/access';
import { removeCommunityPost } from '@/features/community/server/actions';
import { readCommunityFeed } from '@/features/community/server/feed';
import { AreaShell, panelCard } from '@/features/member/components/area-shell';
import { greetingName } from '@/features/products/names';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: COMMUNITY_TITLE };

const postDate = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

type SearchParams = Promise<{ antes?: string | string[]; resultado?: string | string[] }>;

export default async function CommunitiesPage({ searchParams }: { searchParams: SearchParams }) {
  const [{ session, canModerate, canWrite }, { antes, resultado }] = await Promise.all([
    requireCommunityAccess(),
    searchParams,
  ]);
  const cursor = typeof antes === 'string' && /^\d{1,10}$/.test(antes) ? Number(antes) : 0;
  const before = cursor > 0 && cursor <= 2_147_483_647 ? cursor : undefined;
  const { posts, nextCursor } = await readCommunityFeed(before);

  return (
    <AreaShell
      account={session.user}
      hasChoice={false}
      communityTab="current"
      narrow
      backLink={{
        href: canModerate ? '/admin' : '/menu',
        label: canModerate ? 'Voltar ao painel' : 'Voltar para suas áreas',
      }}
      title={COMMUNITY_TITLE}
      intro="Compartilhe dúvidas e aprendizados com alunas da Loja Pronta e do SLL."
    >
      {before === undefined ? <CommunityFeedRefresh /> : null}
      {canWrite && before === undefined ? (
        <div className={panelCard}>
          <CommunityPostForm submissionId={crypto.randomUUID()} />
        </div>
      ) : null}
      <section aria-labelledby="publicacoes" className="flex min-w-0 flex-col gap-4">
        <h2 id="publicacoes" className="scroll-mt-32 text-headline font-semibold">
          {before === undefined ? 'Publicações recentes' : 'Publicações anteriores'}
        </h2>
        {resultado === 'removida' ? (
          <output className="text-body text-progress-text">Publicação removida.</output>
        ) : null}
        {resultado === 'erro-remocao' ? (
          <p role="alert" className="text-body text-destructive">
            Não foi possível remover a publicação. Tente de novo.
          </p>
        ) : null}
        {posts.length ? (
          <ul className="flex flex-col gap-4">
            {posts.map((post) => {
              const name = greetingName(post);
              const author = name && !name.includes('@') ? name : 'Aluna';
              const canRemove = canWrite && (canModerate || post.authorId === session.user.id);

              return (
                <li key={post.id}>
                  <article className={cn(panelCard, 'min-w-0 gap-3')}>
                    <div>
                      <h3 className="text-body font-semibold wrap-anywhere">{author}</h3>
                      <time
                        dateTime={post.createdAt.toISOString()}
                        className="text-sm text-muted-foreground"
                      >
                        {postDate.format(post.createdAt)}
                      </time>
                    </div>
                    <p className="text-body wrap-anywhere whitespace-pre-wrap">{post.body}</p>
                    {canRemove ? (
                      <ConfirmAction
                        label="Remover publicação"
                        title="Quer remover esta publicação?"
                        description="O texto deixará de aparecer para todas as pessoas da comunidade."
                      >
                        <form action={removeCommunityPost.bind(null, post.id)}>
                          <Button type="submit" variant="destructive" className="w-fit">
                            Confirmar remoção
                          </Button>
                        </form>
                      </ConfirmAction>
                    ) : null}
                  </article>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={cn(panelCard, 'text-body text-muted-foreground')}>
            {before === undefined
              ? 'Ainda não há publicações. Que tal compartilhar uma dúvida ou contar como sua loja está indo?'
              : 'Não há mais publicações anteriores.'}
          </p>
        )}
        {before !== undefined || nextCursor !== undefined ? (
          <nav aria-label="Páginas das publicações" className="flex flex-wrap gap-3">
            {before !== undefined ? (
              <Button asChild variant="ghost" className="w-fit">
                <Link href={`${COMMUNITY_PATH}#publicacoes`} prefetch={false}>
                  Voltar às recentes
                </Link>
              </Button>
            ) : null}
            {nextCursor !== undefined ? (
              <Button asChild variant="soft" className="w-fit">
                <Link href={`${COMMUNITY_PATH}?antes=${nextCursor}#publicacoes`} prefetch={false}>
                  Ver publicações anteriores
                </Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </AreaShell>
  );
}
