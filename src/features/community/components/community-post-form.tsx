'use client';

import { useActionState } from 'react';
import { Send } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { COMMUNITY_POST_MAX_LENGTH, type CommunityPath } from '../model';
import { publishCommunityPost } from '../server/actions';

export function CommunityPostForm({
  submissionId,
  authorName,
  basePath,
}: {
  submissionId: string;
  authorName: string;
  /** O endereço do mural onde o formulário está, para o envio sem JavaScript voltar para ele. */
  basePath: CommunityPath;
}) {
  const [state, action, pending] = useActionState(publishCommunityPost, { submissionId }, basePath);
  const status = state.published && !pending ? 'Publicação compartilhada na comunidade.' : '';

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="submissionId" value={state.submissionId} />
      <Field>
        <div className="mb-1 flex items-center gap-3">
          <Avatar name={authorName} className="size-11" />
          <label htmlFor="community-post" className="text-headline font-semibold wrap-anywhere">
            Escreva uma publicação
          </label>
        </div>
        <Textarea
          id="community-post"
          name="body"
          required
          readOnly={pending}
          maxLength={COMMUNITY_POST_MAX_LENGTH}
          defaultValue={state.body}
          aria-invalid={state.fieldInvalid}
          aria-describedby={
            state.error ? 'community-post-help community-post-error' : 'community-post-help'
          }
          placeholder="O que você quer compartilhar?"
          className="max-h-96 min-h-28"
        />
        <FieldError id="community-post-error">{state.error}</FieldError>
      </Field>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p id="community-post-help" className="text-sm text-muted-foreground">
          Até 2.000 caracteres. Visível para membros da comunidade.
        </p>
        <Button type="submit" className="sm:w-fit" loading={pending} loadingText="Publicando…">
          <Send aria-hidden="true" />
          Publicar
        </Button>
      </div>
      <output className={status ? 'text-body text-progress-text' : 'sr-only'}>{status}</output>
    </form>
  );
}
