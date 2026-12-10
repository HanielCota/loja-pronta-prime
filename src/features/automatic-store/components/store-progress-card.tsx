'use client';

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  LoaderCircleIcon,
  StoreIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SllProgress } from '@/features/sll/components/sll-progress';
import { AUTOMATIC_STORE_PATH, SETUP_FAILED_MESSAGE, type StoreProgress } from '../journey';

const REFRESH_IN_MS = 5_000;

/**
 * Card flutuante da montagem da loja: fica em todas as páginas da área enquanto a loja é montada,
 * e no fim mostra o aviso até ela abrir a página da loja.
 */
export function StoreProgressCard({ initial }: { initial: StoreProgress }) {
  const [progress, setProgress] = useState(initial);
  const [open, setOpen] = useState(false);
  const building = progress.step === 'building';

  useEffect(() => {
    if (building === false) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      fetch('/api/sellbridge/progress', { cache: 'no-store', signal: controller.signal })
        .then((response) =>
          response.ok ? (response.json() as Promise<StoreProgress | null>) : null,
        )
        .then((next) => {
          if (next !== null) setProgress(next);
        })
        .catch(() => {});
    }, REFRESH_IN_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [building]);

  const visible = building || progress.noticePending;
  if (visible === false) return null;

  return (
    <aside
      aria-label="Sua loja na Shopee"
      className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-[420px] rounded-card bg-card p-5 shadow-card sm:inset-x-auto sm:right-6 sm:bottom-6 forced-colors:border forced-colors:border-[CanvasText]"
    >
      <div aria-live="polite" className="flex flex-col gap-3">
        {building ? (
          <Building progress={progress} open={open} onToggle={() => setOpen(!open)} />
        ) : null}
        {progress.step === 'live' ? <Live /> : null}
        {progress.step === 'failed' ? <Failed /> : null}
      </div>
    </aside>
  );
}

function Building({
  progress,
  open,
  onToggle,
}: {
  progress: StoreProgress;
  open: boolean;
  onToggle: () => void;
}) {
  const summary = progress.summary;
  const headline = summary?.headline ?? 'Montando sua loja: preparando os produtos';

  return (
    <>
      <p className="flex items-start gap-3 text-body font-semibold text-foreground">
        <LoaderCircleIcon
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 animate-spin text-link motion-reduce:animate-none"
        />
        {headline}
      </p>
      <SllProgress
        completed={summary?.published ?? 0}
        total={summary?.total ?? 0}
        label="Produtos publicados"
      />
      <p className="text-body text-muted-foreground">
        Pode continuar usando a área. Avisamos aqui quando terminar.
      </p>
      {summary !== null && summary.lines.length > 0 ? (
        <>
          <Button
            variant="ghost"
            size="inline"
            aria-expanded={open}
            onClick={onToggle}
            className="w-fit gap-2 px-2"
          >
            {open ? 'Esconder os produtos' : 'Ver os produtos'}
            <ChevronDownIcon aria-hidden="true" className={open ? 'rotate-180' : undefined} />
          </Button>
          {open ? (
            <ul className="flex max-h-60 flex-col gap-2 overflow-y-auto">
              {summary.lines.map((line) => (
                <li key={line.productId} className="flex items-start gap-3 text-body">
                  {line.state === 'done' ? (
                    <CheckCircle2Icon
                      aria-hidden="true"
                      className="mt-0.5 size-5 shrink-0 text-progress"
                    />
                  ) : line.state === 'problem' ? (
                    <AlertCircleIcon
                      aria-hidden="true"
                      className="mt-0.5 size-5 shrink-0 text-destructive"
                    />
                  ) : (
                    <LoaderCircleIcon
                      aria-hidden="true"
                      className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                    />
                  )}
                  <span>
                    <span className="block text-foreground">{line.title}</span>
                    <span className="block text-muted-foreground">{line.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function Live() {
  return (
    <>
      <p className="flex items-start gap-3 text-body font-semibold text-foreground">
        <StoreIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-progress" />
        Sua loja está no ar
      </p>
      <Button asChild>
        <Link href={AUTOMATIC_STORE_PATH}>Ver minha loja</Link>
      </Button>
    </>
  );
}

function Failed() {
  return (
    <>
      <p className="flex items-start gap-3 text-body font-semibold text-foreground">
        <AlertCircleIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
        {SETUP_FAILED_MESSAGE}
      </p>
      <Button asChild variant="soft">
        <Link href={AUTOMATIC_STORE_PATH}>Ver o que aconteceu</Link>
      </Button>
    </>
  );
}
