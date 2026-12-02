'use client';

import { useActionState } from 'react';
import { LockKeyhole, Send } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { COMMUNITY_POST_MAX_LENGTH, type CommunityPath } from '../model';
import { publishCommunityPost } from '../server/actions';

export function CommunityPostForm({
  submissionId,
  authorName,
  authorImage,
  basePath,
}: {
  submissionId: string;
  authorName: string;
  authorImage?: string | null | undefined;
  /** O endereço do mural onde o formulário está, para o envio sem JavaScript voltar para ele. */
  basePath: CommunityPath;
}) {
  const [state, action, pending] = useActionState(publishCommunityPost, { submissionId }, basePath);
  const status = state.published && !pending ? 'Publicação compartilhada na comunidade.' : '';

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="submissionId" value={state.submissionId} />
      <Field className="flex-row items-start gap-3">
        <Avatar name={authorName} image={authorImage} className="mt-0.5 hidden size-11 sm:flex" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor="community-post" className="text-body font-semibold">
            Nova publicação
          </label>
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
            placeholder="Conte uma conquista ou faça uma pergunta"
            className="field-sizing-content max-h-96 min-h-28"
          />
          <FieldError id="community-post-error">{state.error}</FieldError>
        </div>
      </Field>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:ps-14">
        <p
          id="community-post-help"
          className="flex items-start gap-2 text-sm text-pretty text-muted-foreground"
        >
          <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Só você e a equipe veem. Até 2.000 caracteres.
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
