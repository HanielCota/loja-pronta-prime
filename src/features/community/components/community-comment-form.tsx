'use client';

import { useActionState } from 'react';
import { SendHorizontal } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { COMMUNITY_COMMENT_MAX_LENGTH } from '@/lib/community-limits';
import { type CommunityPath } from '../model';
import { publishCommunityComment } from '../server/actions';

/** O campo de comentário no pé de cada publicação. O id é o alvo do botão “Comentar”. */
export function CommunityCommentForm({
  postId,
  fieldId,
  authorName,
  authorImage,
  submissionId,
  basePath,
}: {
  basePath: CommunityPath;
  postId: number;
  fieldId: string;
  authorName: string;
  authorImage?: string | null | undefined;
  /** Gerado no servidor: o mesmo valor na página pronta e depois de carregar o JavaScript. */
  submissionId: string;
}) {
  const [state, action, pending] = useActionState(
    publishCommunityComment.bind(null, postId),
    { submissionId },
    `${basePath}#publicacao-${postId}`,
  );
  const errorId = `${fieldId}-error`;

  return (
    <form action={action} className="flex items-start gap-3">
      <input type="hidden" name="submissionId" value={state.submissionId} />
      <Avatar name={authorName} image={authorImage} className="mt-0.5 size-10" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <label htmlFor={fieldId} className="sr-only">
          Escreva um comentário
        </label>
        <div className="flex items-end gap-2">
          <Textarea
            id={fieldId}
            name="body"
            required
            rows={1}
            readOnly={pending}
            maxLength={COMMUNITY_COMMENT_MAX_LENGTH}
            defaultValue={state.body}
            key={state.submissionId}
            aria-invalid={state.fieldInvalid}
            aria-describedby={state.error ? errorId : undefined}
            placeholder="Escreva um comentário…"
            className="field-sizing-content max-h-60 min-h-12 bg-card"
          />
          <Button
            type="submit"
            size="icon"
            className="shrink-0 rounded-full"
            aria-label="Enviar comentário"
            loading={pending}
            loadingText="Enviando comentário"
          >
            <SendHorizontal aria-hidden="true" />
          </Button>
        </div>
        <FieldError id={errorId}>{state.error}</FieldError>
        <output className="sr-only">
          {state.published && !pending ? 'Comentário publicado.' : ''}
        </output>
      </div>
    </form>
  );
}
