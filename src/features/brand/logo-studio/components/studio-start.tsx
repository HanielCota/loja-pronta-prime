'use client';

import { SparklesIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GENERATION_COMING_SOON } from '../model';
import { UploadLink } from './upload-link';

/**
 * Quando o logo não começa sozinho: a criação falhou (tentar de novo), ela mudou o nome da loja
 * (criar com o nome novo), a IA ainda não está ligada ou as criações acabaram. Sem perguntas:
 * um botão cria o logo com o que ela contou na conversa, ou ela manda o próprio.
 */
export function StudioStart({
  titleId,
  generationsLeft,
  generationAvailable,
  hasLogos,
  renamed,
  error,
  errorId,
  busy,
  onCreate,
  onUpload,
  onShowLogos,
}: {
  titleId: string;
  generationsLeft: number;
  generationAvailable: boolean;
  hasLogos: boolean;
  renamed: boolean;
  error: string | undefined;
  errorId: string;
  busy: boolean;
  onCreate: () => void;
  onUpload: (file: File) => void;
  onShowLogos: () => void;
}) {
  const canCreate = generationAvailable && generationsLeft > 0;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1
          id={titleId}
          tabIndex={-1}
          className="text-title font-bold text-balance outline-none sm:text-title-lg"
        >
          {renamed ? 'Um logo com o nome novo' : 'O seu logo'}
        </h1>
        <p className="text-body text-pretty text-muted-foreground">
          {!generationAvailable
            ? `${GENERATION_COMING_SOON} Enquanto isso, você pode enviar a imagem do seu logo.`
            : canCreate
              ? 'A IA cria o logo sozinha, com o que você contou na conversa: as cores, o estilo e o que você vende.'
              : 'Você já criou todos os logos que dava. Escolha um deles pra seguir.'}
        </p>
      </div>

      <p
        id={errorId}
        role="alert"
        className="rounded-2xl bg-destructive-soft px-4 py-3 text-body text-pretty text-destructive empty:hidden forced-colors:border forced-colors:border-[CanvasText]"
      >
        {error}
      </p>

      <div className="flex flex-col gap-3">
        {canCreate ? (
          <Button
            type="button"
            disabled={busy}
            aria-describedby={error ? errorId : undefined}
            onClick={onCreate}
          >
            <SparklesIcon aria-hidden="true" />
            {error ? 'Tentar de novo' : 'Criar meu logo'}
          </Button>
        ) : null}
        {hasLogos ? (
          <Button type="button" variant="soft" disabled={busy} onClick={onShowLogos}>
            Ver os meus logos
          </Button>
        ) : null}
        <UploadLink disabled={busy} onUpload={onUpload} />
      </div>
    </div>
  );
}
