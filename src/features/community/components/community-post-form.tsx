'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { ImagePlus, LockKeyhole, Send, X } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useHydrated } from '@/hooks/use-hydrated';
import { formatBytes } from '@/lib/format-bytes';
import { shrinkImage } from '@/lib/shrink-image';
import { cn } from '@/lib/utils';
import { COMMUNITY_POST_MAX_LENGTH } from '@/lib/community-limits';
import { type CommunityPath, type CommunityPostState } from '../model';
import { COMMUNITY_PHOTO_ACCEPT, COMMUNITY_PHOTO_MAX_BYTES } from '../photo';
import { publishCommunityPost } from '../server/actions';

const unreadablePhoto = 'Não deu pra abrir essa foto. Escolha uma imagem JPG, PNG ou WebP.';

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
  const hydrated = useHydrated();
  const photoInput = useRef<HTMLInputElement>(null);
  /** Problema achado no navegador, antes de enviar (some ao escolher outra foto). */
  const [localError, setLocalError] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  /**
   * A foto escolhida, com a resposta do servidor da hora da escolha: depois do envio, o React
   * limpa o campo do arquivo, e a prévia some junto (vale só enquanto a resposta for a mesma).
   */
  const [chosen, setChosen] = useState<{
    url: string;
    name: string;
    size: number;
    state: CommunityPostState;
  } | null>(null);
  const photo = chosen?.state === state ? chosen : null;
  useEffect(() => (chosen ? () => URL.revokeObjectURL(chosen.url) : undefined), [chosen]);
  const serverPhotoError = photo ? undefined : state.photoInvalid ? state.error : undefined;
  const photoError = localError ?? serverPhotoError;
  const textError = state.photoInvalid ? undefined : state.error;

  function clearPhoto() {
    if (photoInput.current) photoInput.current.value = '';
    setChosen(null);
    setLocalError(undefined);
  }

  return (
    <form
      action={action}
      onSubmit={(event) => {
        // Ainda reduzindo a foto: espera, pra não mandar o arquivo grande.
        if (preparing) event.preventDefault();
      }}
      className="flex flex-col gap-4"
    >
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
              textError ? 'community-post-help community-post-error' : 'community-post-help'
            }
            placeholder="Conte uma conquista ou faça uma pergunta"
            className="field-sizing-content max-h-96 min-h-28"
          />
          <FieldError id="community-post-error">{textError}</FieldError>
        </div>
      </Field>

      <Field
        data-invalid={Boolean(photoError) || undefined}
        className="flex flex-col gap-2 sm:ps-14"
      >
        <label
          id="community-photo-title"
          htmlFor="community-photo"
          className={hydrated ? 'sr-only' : 'text-body font-semibold'}
        >
          Foto (opcional)
        </label>
        {photo ? (
          // A prévia da foto escolhida, com o botão de remover antes de publicar.
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.url}
              alt="Prévia da foto escolhida"
              className="size-20 shrink-0 rounded-2xl bg-muted object-cover forced-colors:border forced-colors:border-[CanvasText]"
            />
            <div className="flex min-w-0 flex-col items-start gap-1">
              <p className="max-w-full truncate text-sm text-muted-foreground">
                {`${photo.name} · ${formatBytes(photo.size)}`}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="inline"
                className="-ms-2 px-2"
                onClick={clearPhoto}
              >
                <X aria-hidden="true" />
                Remover foto
              </Button>
            </div>
          </div>
        ) : null}
        <input
          ref={photoInput}
          id="community-photo"
          name="photo"
          type="file"
          accept={COMMUNITY_PHOTO_ACCEPT}
          aria-invalid={Boolean(photoError) || undefined}
          aria-describedby={
            photoError ? 'community-post-help community-photo-error' : 'community-post-help'
          }
          onChange={async (event) => {
            // Foto do celular passa fácil de 5 MB (e acima de 6 MB o servidor nem recebe): reduz
            // aqui mesmo. Sem JavaScript, vale o limite escrito na ajuda.
            const input = event.currentTarget;
            const file = input.files?.[0];
            setLocalError(undefined);
            setChosen(null);
            if (!file) return;
            let upload: File = file;
            if (file.size > COMMUNITY_PHOTO_MAX_BYTES) {
              setPreparing(true);
              const smaller = await shrinkImage(file);
              setPreparing(false);
              if (!smaller) {
                input.value = '';
                setLocalError(unreadablePhoto);
                return;
              }
              const extension = smaller.type === 'image/webp' ? 'webp' : 'jpg';
              upload = new File([smaller], `foto.${extension}`, { type: smaller.type });
              const transfer = new DataTransfer();
              transfer.items.add(upload);
              input.files = transfer.files;
            }
            setChosen({
              url: URL.createObjectURL(upload),
              name: file.name,
              size: upload.size,
              state,
            });
          }}
          className={
            hydrated
              ? 'peer sr-only'
              : 'min-h-12 w-full min-w-0 rounded-field border border-input bg-card p-3 text-sm text-foreground outline-none file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-primary-soft file:px-4 file:text-sm file:font-semibold file:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring forced-colors:file:border forced-colors:file:border-[ButtonText]'
          }
        />
        {hydrated && !photo ? (
          // O "botão" é o rótulo do campo: tocar abre a escolha de arquivo. O nome do campo vem
          // do rótulo escondido acima, então este texto não é lido de novo.
          <Button
            asChild
            variant="soft"
            className={cn(
              'w-fit cursor-pointer px-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-focus-visible:outline-solid',
              preparing && 'pointer-events-none opacity-70',
            )}
          >
            <label htmlFor="community-photo" aria-hidden="true">
              <ImagePlus aria-hidden="true" />
              {preparing ? 'Preparando a foto…' : 'Adicionar foto'}
            </label>
          </Button>
        ) : null}
        <FieldError id="community-photo-error">{photoError}</FieldError>
      </Field>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:ps-14">
        <p
          id="community-post-help"
          className="flex items-start gap-2 text-sm text-pretty text-muted-foreground"
        >
          <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Só você e a equipe veem. Até 2.000 caracteres e uma foto JPG, PNG ou WebP.
        </p>
        <Button
          type="submit"
          className="sm:w-fit"
          loading={pending || preparing}
          loadingText={preparing ? 'Preparando foto…' : 'Publicando…'}
        >
          <Send aria-hidden="true" />
          Publicar
        </Button>
      </div>
      <output className={status ? 'text-body text-progress-text' : 'sr-only'}>{status}</output>
    </form>
  );
}
