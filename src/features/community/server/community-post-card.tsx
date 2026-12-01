import Link from 'next/link';
import { Heart, MessageCircle } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { greetingName } from '@/features/products/names';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import { cn } from '@/lib/utils';
import { countLabel, type CommunityPath } from '../model';
import { removeCommunityComment, removeCommunityPost, toggleCommunityLike } from './actions';
import type { readCommunityFeed } from './feed';
import { CommunityCommentForm } from '../components/community-comment-form';
import { CommunityLikeButton } from '../components/community-like-button';

type Post = Awaited<ReturnType<typeof readCommunityFeed>>['posts'][number];

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** O nome público: o apelido ou o nome, nunca o e-mail. */
function publicName(person: { name: string; preferredName: string | null }) {
  const name = greetingName(person);
  return name && !name.includes('@') ? name : 'Aluna';
}

function PostDate({ date }: { date: Date }) {
  return (
    <time dateTime={date.toISOString()} className="text-sm text-muted-foreground">
      {dateFormat.format(date)}
    </time>
  );
}

/**
 * Uma publicação no mural, como nas comunidades de cursos: autora, texto, curtidas e a conversa
 * logo abaixo. Tudo funciona como formulário comum, sem JavaScript.
 */
export function CommunityPostCard({
  post,
  viewerId,
  viewerName,
  canWrite,
  canModerate,
  expandHref,
  basePath,
}: {
  basePath: CommunityPath;
  post: Post;
  viewerId: string;
  viewerName: string;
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

  return (
    <article
      id={`publicacao-${post.id}`}
      aria-labelledby={titleId}
      className={cn(panelCard, 'min-w-0 scroll-mt-24 gap-0 p-0 sm:p-0')}
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <header className="flex items-center gap-3">
          <Avatar name={author} className="size-11" />
          <div className="flex min-w-0 flex-1 flex-col">
            <h3 id={titleId} className="text-body font-semibold wrap-anywhere">
              {author}
            </h3>
            <PostDate date={post.createdAt} />
          </div>
        </header>
        <p className="text-body wrap-anywhere whitespace-pre-wrap">{post.body}</p>
        {post.likeCount || post.commentCount ? (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {post.likeCount ? (
              <span className="inline-flex items-center gap-1.5">
                <Heart aria-hidden="true" className="size-4 fill-current text-link" />
                {countLabel(post.likeCount, 'curtida', 'curtidas')}
              </span>
            ) : null}
            {post.commentCount ? (
              <span>{countLabel(post.commentCount, 'comentário', 'comentários')}</span>
            ) : null}
          </p>
        ) : null}
      </div>

      {canWrite ? (
        <div className="flex flex-wrap items-center gap-1 border-t border-border px-2 py-1 sm:px-3 forced-colors:border-[CanvasText]">
          <form action={toggleCommunityLike.bind(null, post.id, basePath)}>
            <CommunityLikeButton liked={post.likedByViewer} />
          </form>
          {/* Atalho de toque para o campo: no teclado, o próprio campo vem logo depois. */}
          <label
            htmlFor={fieldId}
            aria-hidden="true"
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-body text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <MessageCircle className="size-5" />
            Comentar
          </label>
          {canRemovePost ? (
            <div className="ms-auto">
              <ConfirmAction
                label="Remover publicação"
                title="Quer remover esta publicação?"
                description="O texto e os comentários deixarão de aparecer para todas as pessoas da comunidade."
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
      ) : null}

      {post.comments.length || canWrite ? (
        // Sem marco (region): várias publicações da mesma autora repetiriam o nome. A lista
        // leva o nome “Comentários”, e o leitor de tela chega pelo título da publicação.
        <div className="flex flex-col gap-4 border-t border-border p-5 sm:p-6 forced-colors:border-[CanvasText]">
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
                    <Avatar name={name} className="mt-0.5 size-10" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="rounded-2xl bg-muted px-4 py-3 forced-colors:border forced-colors:border-[CanvasText]">
                        <p className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-body font-semibold wrap-anywhere">{name}</span>
                          <PostDate date={comment.createdAt} />
                        </p>
                        <p className="text-body wrap-anywhere whitespace-pre-wrap">
                          {comment.body}
                        </p>
                      </div>
                      {canRemove ? (
                        <ConfirmAction
                          label="Remover comentário"
                          title="Quer remover este comentário?"
                          description="O texto deixará de aparecer para todas as pessoas da comunidade."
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
              submissionId={crypto.randomUUID()}
              basePath={basePath}
            />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
