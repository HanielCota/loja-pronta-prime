'use client';

import { LoaderCircleIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { AUTOMATIC_STORE_PATH, type StoreProgress } from '../journey';

const POLL_EVERY_IN_MS = 3_000;
const WAIT_LIMIT_IN_MS = 60_000;

/**
 * "Ligando sua loja...": pergunta à Loja Pronta a cada 3 s se o aviso da loja ligada chegou. Depois
 * de 60 s pede para o servidor conferir direto no SellBridge e mostra um botão para tentar de novo.
 */
export function ConnectionWaiter() {
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setInterval(() => {
      const late = Date.now() - startedAt >= WAIT_LIMIT_IN_MS;
      fetch(`/api/sellbridge/progress${late ? '?recuperar=1' : ''}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
        .then((response) =>
          response.ok ? (response.json() as Promise<StoreProgress | null>) : null,
        )
        .then((progress) => {
          if (progress !== null && progress.step !== 'shopee') {
            clearInterval(timer);
            router.replace(AUTOMATIC_STORE_PATH);
          } else if (progress?.connectionStatus === 'failed' || late) {
            clearInterval(timer);
            if (progress?.connectionStatus === 'failed') router.replace(AUTOMATIC_STORE_PATH);
            else setTimedOut(true);
          }
        })
        .catch(() => {});
    }, POLL_EVERY_IN_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [router]);

  if (timedOut) {
    return (
      <output className="flex flex-col gap-3">
        <p className="text-body text-pretty">
          A Shopee está demorando para responder. Toque abaixo para conferir sua loja.
        </p>
        <Button onClick={() => router.replace(AUTOMATIC_STORE_PATH)}>Conferir minha loja</Button>
      </output>
    );
  }

  return (
    <output className="flex items-center gap-3 text-body font-semibold">
      <LoaderCircleIcon
        aria-hidden="true"
        className="size-5 shrink-0 animate-spin text-link motion-reduce:animate-none"
      />
      Ligando sua loja...
    </output>
  );
}
