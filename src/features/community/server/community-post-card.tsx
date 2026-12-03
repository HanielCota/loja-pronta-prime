import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { greetingName } from '@/features/products/names';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import { cn } from '@/lib/utils';
import { countLabel, postedAgo, type CommunityPath } from '../model';
import { communityPhotoSrc } from '../photo';
import { removeCommunityComment, removeCommunityPost, toggleCommunityLike } from './actions';
import type { readCommunityFeed } from './feed';
import { CommunityCommentForm } from '../components/community-comment-form';
import { CommunityLikeButton } from '../components/community-like-button';

type Post = Awaited<ReturnType<typeof readCommunityFeed>>['posts'][number];

const fullDateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** O nome público: o apelido ou o nome, nunca o e-mail. */
function publicName(person: { name: string; preferredName: string | null }) {
  const name = greetingName(person);
  return name && !name.includes('@') ? name : 'Aluna';
}

/** “Há 2 horas” na tela; a data completa fica no `title` e no `dateTime`. */
function PostDate({ date, now }: { date: Date; now: Date }) {
  return (
    <time
      dateTime={date.toISOString()}
      title={fullDateFormat.format(date)}
      className="text-sm text-muted-foreground"
    >
      {postedAgo(date, now)}
    </time>
  );
}

/** A etiqueta de quem responde pela plataforma: a resposta da equipe não se perde na conversa. */
function TeamBadge({ onSoft = false }: { onSoft?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-sm font-semibold text-link forced-colors:border forced-colors:border-[CanvasText]',
        // Dentro do balão roxo da equipe, a etiqueta usa o branco do cartão para não sumir.
        onSoft ? 'bg-card' : 'bg-primary-soft',
      )}
    >
      Equipe
    </span>
  );
}

/**
 * Uma publicação no mural, como nas comunidades de cursos: autora, texto, curtidas e a conversa
 * logo abaixo. Tudo funciona como formulário comum, sem JavaScript.
 */
export function CommunityPostCard({
  post,
  now,
  viewerId,
  viewerName,
  viewerImage,
  canWrite,
  canModerate,
  expandHref,
  basePath,
}: {
  basePath: CommunityPath;
  post: Post;
  /** A mesma hora para o mural inteiro: “há 2 horas” não muda de cartão para cartão. */
  now: Date;
  viewerId: string;
  viewerName: string;
  /** A foto do perfil é privada: só aparece nas publicações e comentários de quem está vendo. */
  viewerImage: string | null | undefined;
  canWrite: boolean;
  canModerate: boolean;
  /** O endereço que abre todos os comentários desta publicação. */
  expandHref: string;
}) {
  const author = publicName(post);
  const titleId = `publicacao-${post.id}-autora`;
  const fieldId = `comentario-${post.id}`;
  const canRemovePost = canWrite && (canModerate || post.authorId === viewerId);
  const hiddenComments = post.commentCount - post.comments.length;
  const imageOf = (authorId: string) => (authorId === viewerId ? viewerImage : undefined);

  return (
    <article
      id={`publicacao-${post.id}`}
      aria-labelledby={titleId}
      className={cn(panelCard, 'min-w-0 scroll-mt-24 gap-0 p-0 sm:p-0')}
    >
      <div className="flex flex-col gap-3 p-5 sm:px-6 sm:pt-6">
        <header className="flex items-center gap-3">
          <Avatar name={author} image={imageOf(post.authorId)} className="size-11" />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 id={titleId} className="text-body font-semibold wrap-anywhere">
                {author}
              </h3>
              {post.isTeam ? <TeamBadge /> : null}
            </div>
            <PostDate date={post.createdAt} now={now} />
          </div>
        </header>
        <p className="text-body text-pretty wrap-anywhere whitespace-pre-wrap">{post.body}</p>
        {post.photoId && post.photoWidth && post.photoHeight ? (
          // Foto privada, servida pela rota que confere quem pode ver; o tamanho guardado reserva
          // o espaço antes de ela carregar. Foto em pé não passa da altura da tela.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={communityPhotoSrc(post.id, post.photoId)}
            alt={`Foto da publicação de ${author}`}
            width={post.photoWidth}
            height={post.photoHeight}
            loading="lazy"
            decoding="async"
            className="h-auto max-h-[70vh] w-full rounded-2xl bg-muted object-contain forced-colors:border forced-colors:border-[CanvasText]"
          />
        ) : null}
      </div>

      {canWrite ? (
        <div className="mx-3 flex flex-wrap items-center gap-1 border-t border-border py-1 sm:mx-4 forced-colors:border-[CanvasText]">
          <form action={toggleCommunityLike.bind(null, post.id, basePath)}>
            <CommunityLikeButton liked={post.likedByViewer} count={post.likeCount} />
          </form>
          {/* Atalho de toque para o campo: no teclado, o próprio campo vem logo depois. */}
          <label
            htmlFor={fieldId}
            aria-hidden="true"
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-body text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <MessageCircle className="size-5" />
            Comentar
            {post.commentCount ? (
              <span className="tabular-nums">{post.commentCount.toLocaleString('pt-BR')}</span>
            ) : null}
          </label>
          {canRemovePost ? (
            <div className="ms-auto">
              <ConfirmAction
                label="Remover publicação"
                title="Quer remover esta publicação?"
                description={
                  post.photoId
                    ? 'O texto, a foto e os comentários deixarão de aparecer para você e para a equipe.'
                    : 'O texto e os comentários deixarão de aparecer para você e para a equipe.'
                }
              >
                <form action={removeCommunityPost.bind(null, post.id, basePath)}>
                  <Button type="submit" variant="destructive" className="w-fit">
                    Confirmar remoção
                  </Button>
                </form>
              </ConfirmAction>
            </div>
          ) : null}
        </div>
      ) : post.likeCount || post.commentCount ? (
        // Sem os botões (quem acessa como a aluna, só para ver), as contagens ficam escritas.
        <p className="mx-5 flex flex-wrap gap-x-4 gap-y-1 border-t border-border py-3 text-sm text-muted-foreground sm:mx-6 forced-colors:border-[CanvasText]">
          {post.likeCount ? <span>{countLabel(post.likeCount, 'curtida', 'curtidas')}</span> : null}
          {post.commentCount ? (
            <span>{countLabel(post.commentCount, 'comentário', 'comentários')}</span>
          ) : null}
        </p>
      ) : null}

      {post.comments.length || canWrite ? (
        // Sem marco (region): várias publicações da mesma autora repetiriam o nome. A lista
        // leva o nome “Comentários”, e o leitor de tela chega pelo título da publicação.
        <div className="flex flex-col gap-4 rounded-b-card bg-muted/40 p-5 sm:px-6 forced-colors:border-t forced-colors:border-[CanvasText]">
          {hiddenComments > 0 ? (
            <Link
              href={expandHref}
              prefetch={false}
              scroll={false}
              className="inline-flex min-h-11 w-fit items-center text-body font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {hiddenComments === 1
                ? 'Ver o comentário anterior'
                : `Ver os ${hiddenComments.toLocaleString('pt-BR')} comentários anteriores`}
            </Link>
          ) : null}
          {post.comments.length ? (
            <ul aria-label="Comentários" className="flex flex-col gap-3">
              {post.comments.map((comment) => {
                const name = publicName(comment);
                const canRemove = canWrite && (canModerate || comment.authorId === viewerId);

                return (
                  <li key={comment.id} className="flex items-start gap-3">
                    <Avatar
                      name={name}
                      image={imageOf(comment.authorId)}
                      className="mt-0.5 size-10"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div
                        className={cn(
                          'rounded-2xl px-4 py-3 forced-colors:border forced-colors:border-[CanvasText]',
                          comment.isTeam ? 'bg-primary-soft' : 'bg-card',
                        )}
                      >
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-body font-semibold wrap-anywhere">{name}</span>
                          {comment.isTeam ? <TeamBadge onSoft /> : null}
                          <PostDate date={comment.createdAt} now={now} />
                        </p>
                        <p className="mt-1 text-body text-pretty wrap-anywhere whitespace-pre-wrap">
                          {comment.body}
                        </p>
                      </div>
                      {canRemove ? (
                        <ConfirmAction
                          label="Remover comentário"
                          title="Quer remover este comentário?"
                          description="O texto deixará de aparecer na conversa."
                        >
                          <form action={removeCommunityComment.bind(null, comment.id, basePath)}>
                            <Button type="submit" variant="destructive" className="w-fit">
                              Confirmar remoção
                            </Button>
                          </form>
                        </ConfirmAction>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {canWrite ? (
            <CommunityCommentForm
              postId={post.id}
              fieldId={fieldId}
              authorName={viewerName}
              authorImage={viewerImage}
              submissionId={crypto.randomUUID()}
              basePath={basePath}
            />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
