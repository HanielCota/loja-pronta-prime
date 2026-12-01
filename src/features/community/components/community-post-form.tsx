'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { COMMUNITY_PATH, COMMUNITY_POST_MAX_LENGTH } from '../model';
import { publishCommunityPost } from '../server/actions';

export function CommunityPostForm({ submissionId }: { submissionId: string }) {
  const [state, action, pending] = useActionState(
    publishCommunityPost,
    { submissionId },
    COMMUNITY_PATH,
  );
  const status = state.published && !pending ? 'Publicação compartilhada na comunidade.' : '';

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="submissionId" value={state.submissionId} />
      <Field>
        <label htmlFor="community-post" className="text-body font-semibold">
          Escreva uma publicação
        </label>
        <p id="community-post-help" className="text-sm text-muted-foreground">
          Até 2.000 caracteres.
        </p>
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
          className="max-h-96"
        />
        <FieldError id="community-post-error">{state.error}</FieldError>
      </Field>
      <Button type="submit" className="sm:w-fit" loading={pending} loadingText="Publicando…">
        Publicar
      </Button>
      <output className={status ? 'text-body text-progress-text' : 'sr-only'}>{status}</output>
    </form>
  );
}
