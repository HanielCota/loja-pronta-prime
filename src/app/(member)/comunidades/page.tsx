import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, MessagesSquare } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { CommunityFeedRefresh } from '@/features/community/components/community-feed-refresh';
import { CommunityPostForm } from '@/features/community/components/community-post-form';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { requireCommunityAccess } from '@/features/community/server/access';
import { removeCommunityPost } from '@/features/community/server/actions';
import { readCommunityFeed } from '@/features/community/server/feed';
import { AreaShell, panelCard } from '@/features/member/components/area-shell';
import { MemberSidebar } from '@/features/member/components/member-sidebar';
import { PRODUCTS, ZE_MAURO_PRODUCT } from '@/features/products/catalog';
import { greetingName } from '@/features/products/names';
import { getStudentExperience } from '@/features/sll/server/experience';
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
  const [{ session, products, canModerate, canWrite }, { antes, resultado }] = await Promise.all([
    requireCommunityAccess(),
    searchParams,
  ]);
  const cursor = typeof antes === 'string' && /^\d{1,10}$/.test(antes) ? Number(antes) : 0;
  const before = cursor > 0 && cursor <= 2_147_483_647 ? cursor : undefined;
  const [{ posts, nextCursor }, experience] = await Promise.all([
    readCommunityFeed(before),
    products.includes('sll') ? getStudentExperience(session.user.id) : null,
  ]);
  const course = experience?.expert === 'ze' ? ZE_MAURO_PRODUCT : PRODUCTS.sll;

  return (
    <AreaShell
      account={session.user}
      hasChoice={false}
      narrow
      memberNavigation={
        <MemberSidebar
          current="community"
          hasStore={products.includes('loja-pronta')}
          course={experience ? course : undefined}
          canModerate={canModerate}
        />
      }
      title={COMMUNITY_TITLE}
      header={
        <div className="rounded-card bg-primary-soft p-5 sm:p-7 forced-colors:border forced-colors:border-[CanvasText]">
          <div className="flex items-start gap-4 sm:items-center">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-card text-link sm:size-14">
              <MessagesSquare aria-hidden="true" className="size-6 sm:size-7" />
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h1 className="text-title font-semibold wrap-anywhere sm:text-title-lg">
                {COMMUNITY_TITLE}
              </h1>
              <p className="max-w-[52ch] text-body text-pretty text-muted-foreground">
                Troque dúvidas e aprendizados com outras alunas.
              </p>
            </div>
          </div>
        </div>
      }
    >
      <CommunityFeedRefresh />
      {canWrite && before === undefined ? (
        <div className={cn(panelCard, 'p-5 sm:p-6')}>
          <CommunityPostForm
            submissionId={crypto.randomUUID()}
            authorName={greetingName(session.user) || 'Aluna'}
          />
        </div>
      ) : null}
      <section aria-labelledby="publicacoes" className="flex min-w-0 flex-col gap-4">
        <h2
          id="publicacoes"
          tabIndex={-1}
          className="scroll-mt-24 text-headline font-semibold focus-visible:outline-2 focus-visible:outline-ring"
        >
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
                  <article className={cn(panelCard, 'min-w-0 gap-4 p-5 sm:p-6')}>
                    <header className="flex items-center gap-3">
                      <Avatar name={author} className="size-11" />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <h3 className="text-body font-semibold wrap-anywhere">{author}</h3>
                        <time
                          dateTime={post.createdAt.toISOString()}
                          className="text-sm text-muted-foreground"
                        >
                          {postDate.format(post.createdAt)}
                        </time>
                      </div>
                    </header>
                    <p className="text-body wrap-anywhere whitespace-pre-wrap">{post.body}</p>
                    {canRemove ? (
                      <footer className="border-t border-border pt-2 forced-colors:border-[CanvasText]">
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
                      </footer>
                    ) : null}
                  </article>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className={cn(panelCard, 'items-start gap-3 p-5 sm:p-6')}>
            <span className="grid size-11 place-items-center rounded-2xl bg-primary-soft text-link">
              <MessagesSquare aria-hidden="true" className="size-5" />
            </span>
            <h3 className="text-body font-semibold">
              {before === undefined
                ? 'Ainda não há publicações'
                : 'Não há mais publicações anteriores'}
            </h3>
            {before === undefined && canWrite ? (
              <p className="text-body text-muted-foreground">
                Você pode começar com uma pergunta ou contar como está indo sua loja.
              </p>
            ) : null}
          </div>
        )}
        {before !== undefined || nextCursor !== undefined ? (
          <nav aria-label="Páginas das publicações" className="flex flex-wrap gap-3">
            {before !== undefined ? (
              <Button asChild variant="ghost" className="w-fit max-w-full whitespace-normal">
                <Link href={`${COMMUNITY_PATH}#publicacoes`} prefetch={false}>
                  <ArrowLeft aria-hidden="true" />
                  Voltar às recentes
                </Link>
              </Button>
            ) : null}
            {nextCursor !== undefined ? (
              <Button asChild variant="soft" className="w-fit max-w-full whitespace-normal">
                <Link href={`${COMMUNITY_PATH}?antes=${nextCursor}#publicacoes`} prefetch={false}>
                  Ver publicações anteriores
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </AreaShell>
  );
}
