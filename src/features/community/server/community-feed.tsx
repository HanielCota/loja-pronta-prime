import Link from 'next/link';
import { ArrowLeft, ArrowRight, MessagesSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { greetingName } from '@/features/products/names';
import { cn } from '@/lib/utils';
import { rowParam, type CommunityPath } from '../model';
import type { requireCommunityAccess } from './access';
import { readCommunityFeed } from './feed';
import { CommunityFeedRefresh } from '../components/community-feed-refresh';
import { CommunityPostCard } from './community-post-card';
import { CommunityPostForm } from '../components/community-post-form';

export type CommunitySearchParams = {
  antes?: string | string[];
  comentarios?: string | string[];
  resultado?: string | string[];
};

/**
 * O mural da comunidade (escrever, publicações, curtidas e comentários). O mesmo conteúdo
 * aparece na área geral e dentro do SLL; `basePath` mantém cada ação no endereço de onde veio.
 */
export async function CommunityFeed({
  access: { session, canModerate, canWrite },
  searchParams: { antes, comentarios, resultado },
  basePath,
}: {
  access: Awaited<ReturnType<typeof requireCommunityAccess>>;
  searchParams: CommunitySearchParams;
  basePath: CommunityPath;
}) {
  const before = rowParam(antes);
  const expanded = rowParam(comentarios);
  // O nome completo, como no avatar da barra do topo: com só o primeiro nome, as iniciais viravam
  // "A" aqui e "AT" lá em cima.
  const viewerName = session.user.name.trim() || greetingName(session.user) || 'Aluna';
  const viewerImage = session.user.image;
  const { posts, nextCursor, now } = await readCommunityFeed(before, session.user.id, {
    seeAll: canModerate,
    expandedPostId: expanded,
  });

  return (
    <>
      <CommunityFeedRefresh />
      {canWrite && before === undefined ? (
        <div className={cn(panelCard, 'p-5 sm:p-6')}>
          <CommunityPostForm
            submissionId={crypto.randomUUID()}
            authorName={viewerName}
            authorImage={viewerImage}
            basePath={basePath}
          />
        </div>
      ) : null}
      <section aria-labelledby="publicacoes" className="flex min-w-0 flex-col gap-4">
        <h2
          id="publicacoes"
          tabIndex={-1}
          className="scroll-mt-24 text-headline font-semibold focus-visible:outline-2 focus-visible:outline-ring"
        >
          {before !== undefined
            ? 'Publicações anteriores'
            : canModerate
              ? 'Publicações das alunas'
              : 'Suas publicações'}
        </h2>
        {resultado === 'removida' ? (
          <output className="text-body text-progress-text">Publicação removida.</output>
        ) : null}
        {resultado === 'comentario-removido' ? (
          <output className="text-body text-progress-text">Comentário removido.</output>
        ) : null}
        {resultado === 'erro-comentario' ? (
          <p role="alert" className="text-body text-destructive">
            Não foi possível remover o comentário. Tente de novo.
          </p>
        ) : null}
        {resultado === 'curtida-limite' ? (
          <p role="alert" className="text-body text-destructive">
            Aguarde um minuto para curtir de novo.
          </p>
        ) : null}
        {resultado === 'erro-curtida' ? (
          <p role="alert" className="text-body text-destructive">
            Não foi possível registrar a curtida. Tente de novo.
          </p>
        ) : null}
        {resultado === 'erro-remocao' ? (
          <p role="alert" className="text-body text-destructive">
            Não foi possível remover a publicação. Tente de novo.
          </p>
        ) : null}
        {posts.length ? (
          <ul className="flex flex-col gap-4">
            {posts.map((post) => (
              <li key={post.id}>
                <CommunityPostCard
                  post={post}
                  now={now}
                  viewerId={session.user.id}
                  viewerName={viewerName}
                  viewerImage={viewerImage}
                  canWrite={canWrite}
                  canModerate={canModerate}
                  basePath={basePath}
                  expandHref={`${basePath}?${new URLSearchParams({
                    ...(before === undefined ? {} : { antes: String(before) }),
                    comentarios: String(post.id),
                  })}#publicacao-${post.id}`}
                />
              </li>
            ))}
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
                Você pode começar com uma pergunta ou contar como está indo sua loja. Outras alunas
                e a equipe podem responder aqui.
              </p>
            ) : null}
          </div>
        )}
        {before !== undefined || nextCursor !== undefined ? (
          <nav aria-label="Páginas das publicações" className="flex flex-wrap gap-3">
            {before !== undefined ? (
              <Button asChild variant="ghost" className="w-fit max-w-full whitespace-normal">
                <Link href={`${basePath}#publicacoes`} prefetch={false}>
                  <ArrowLeft aria-hidden="true" />
                  Voltar às recentes
                </Link>
              </Button>
            ) : null}
            {nextCursor !== undefined ? (
              <Button asChild variant="soft" className="w-fit max-w-full whitespace-normal">
                <Link href={`${basePath}?antes=${nextCursor}#publicacoes`} prefetch={false}>
                  Ver publicações anteriores
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </>
  );
}
