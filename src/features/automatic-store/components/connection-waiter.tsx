'use client';

import { LoaderCircleIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { checkShopeeConnectionAction } from '../server/actions';
import { PendingSubmit } from './pending-submit';
import { AUTOMATIC_STORE_PATH, type StoreProgress } from '../journey';

const POLL_EVERY_IN_MS = 3_000;
const WAIT_LIMIT_IN_MS = 60_000;

/**
 * "Ligando sua loja...": pergunta à Loja Pronta a cada 3 s se o aviso da loja ligada chegou. Depois
 * de 60 s pede para o servidor conferir direto no SellBridge e mostra um botão para tentar de novo.
 */
export function ConnectionWaiter() {
  const hydrated = useHydrated();
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const recovery = new AbortController();
    let pending = false;
    async function check(recover: boolean) {
      const signal = recover ? recovery.signal : controller.signal;
      try {
        const response = await fetch('/api/sellbridge/progress' + (recover ? '?recuperar=1' : ''), {
          cache: 'no-store',
          signal,
        });
        if (!response.ok) return;
        const progress = (await response.json()) as StoreProgress | null;
        if (
          !signal.aborted &&
          progress &&
          (progress.step !== 'shopee' || progress.connectionStatus === 'failed')
        ) {
          clearInterval(timer);
          clearTimeout(deadline);
          router.replace(AUTOMATIC_STORE_PATH);
        }
      } catch {
        // A rede pode cair na volta da Shopee. O prazo da tela continua correndo.
      } finally {
        pending = false;
      }
    }
    const timer = setInterval(() => {
      if (pending) return;
      pending = true;
      void check(false);
    }, POLL_EVERY_IN_MS);
    const deadline = setTimeout(() => {
      clearInterval(timer);
      controller.abort();
      setTimedOut(true);
      void check(true);
    }, WAIT_LIMIT_IN_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(deadline);
      controller.abort();
      recovery.abort();
    };
  }, [router]);

  if (!hydrated) return <ConnectionCheck />;
  if (timedOut) {
    return (
      <div className="flex flex-col gap-3">
        <output className="text-body text-pretty">
          A Shopee está demorando para responder. Toque abaixo para conferir sua loja.
        </output>
        <ConnectionCheck />
      </div>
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

function ConnectionCheck() {
  return (
    <form action={checkShopeeConnectionAction}>
      <PendingSubmit pendingText="Conferindo sua loja...">Conferir minha loja</PendingSubmit>
    </form>
  );
}
