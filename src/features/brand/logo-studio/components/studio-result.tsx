'use client';

import { ArrowRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandKitPreview } from '@/features/brand/components/brand-kit-preview';
import { cn } from '@/lib/utils';
import type { StudioViewLogo } from '../view';
import { logoSrc } from './logo-src';
import { UploadLink } from './upload-link';

/**
 * O logo pronto (ele mesmo fica no quadro): como fica no perfil da loja e no kit de envio e
 * "Continuar". Sem perguntas nem ajustes: a IA já decidiu tudo. Quem tem mais de um logo (do
 * estúdio antigo, ou um que mandou) ainda troca entre eles.
 */
export function StudioResult({
  logos,
  selected,
  storeName,
  titleId,
  busy,
  choosing,
  error,
  errorId,
  onSelect,
  onChoose,
  onUpload,
}: {
  logos: StudioViewLogo[];
  selected: StudioViewLogo;
  storeName: string;
  titleId: string;
  busy: boolean;
  /** O logo está sendo salvo como o da loja. */
  choosing: boolean;
  error: string | undefined;
  errorId: string;
  onSelect: (imageId: string) => void;
  onChoose: () => void;
  onUpload: (file: File) => void;
}) {
  const src = logoSrc(selected.imageId);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <p className="text-body font-semibold text-link">Ficou pronto</p>
        <h1
          id={titleId}
          tabIndex={-1}
          className="text-title font-bold text-balance outline-none sm:text-title-lg"
        >
          Este é o logo da sua loja
        </h1>
        <p className="text-body text-pretty text-muted-foreground">
          {selected.uploaded
            ? 'O logo que você mandou. Veja como fica na sua loja.'
            : 'A IA criou com o que você contou na conversa. Veja como fica na sua loja.'}
        </p>
      </div>

      {/* A descrição serve quem usa leitor de tela; a foto e os logos sobrepostos são decorativos. */}
      <p className="sr-only">
        Prévia ilustrativa da loja: o logo no perfil da loja e no kit de envio, com caixa, adesivo e
        sacola.
      </p>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 rounded-3xl bg-card p-3 shadow-card forced-colors:border forced-colors:border-[CanvasText]">
          <span className="text-sm text-muted-foreground">Prévia ilustrativa da loja</span>
          <div className="flex items-center gap-3 rounded-2xl bg-muted p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt=""
              width={56}
              height={56}
              className="size-14 shrink-0 rounded-full border border-border bg-card object-contain"
            />
            <span className="min-w-0 truncate text-body font-bold">{storeName}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-3xl bg-card p-3 shadow-card forced-colors:border forced-colors:border-[CanvasText]">
          <span className="text-body font-bold">Kit de envio</span>
          <BrandKitPreview logoSrc={src} />
          <span className="text-center text-sm text-muted-foreground">Caixa, adesivo e sacola</span>
        </div>
      </div>

      {logos.length > 1 ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-body font-bold">Seus logos ({logos.length})</legend>
          <div className="flex flex-wrap gap-2.5">
            {logos.map((logo) => {
              const active = logo.imageId === selected.imageId;
              return (
                <button
                  key={logo.imageId}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => onSelect(logo.imageId)}
                  className={cn(
                    'flex w-20 flex-col items-center gap-1 rounded-2xl border-2 bg-card p-1 pb-1.5 text-sm shadow-card outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:opacity-60',
                    active
                      ? 'border-primary font-bold text-foreground forced-colors:border-[Highlight]'
                      : 'border-transparent text-muted-foreground hover:border-border',
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoSrc(logo.imageId)}
                    alt=""
                    width={72}
                    height={72}
                    className="aspect-square w-full rounded-xl border border-border bg-card"
                  />
                  Logo {logo.number}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <p
        id={errorId}
        role="alert"
        className="rounded-2xl bg-destructive-soft px-4 py-3 text-body text-pretty text-destructive empty:hidden forced-colors:border forced-colors:border-[CanvasText]"
      >
        {error}
      </p>

      <div className="flex flex-col gap-3">
        <Button
          type="button"
          disabled={busy && !choosing}
          loading={choosing}
          loadingText="Salvando…"
          onClick={onChoose}
        >
          Continuar
          <ArrowRightIcon aria-hidden="true" />
        </Button>
        <UploadLink disabled={busy} onUpload={onUpload} />
      </div>
    </div>
  );
}
