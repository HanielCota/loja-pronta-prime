'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { useHydrated } from '@/hooks/use-hydrated';

/**
 * Plano B quando o navegador nega a área de transferência (janela sem foco, permissão negada):
 * seleciona o texto num campo escondido e usa o copiar antigo.
 */
function copyWithSelection(text: string): boolean {
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.className = 'fixed -left-[9999px] opacity-0';
  document.body.append(field);
  field.select();
  try {
    // oxlint-disable-next-line typescript/no-deprecated -- plano B dos navegadores que bloqueiam a API nova.
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

/**
 * Copia um texto pra colar na Shopee na hora da entrega. Só aparece com JavaScript (sem ele, o
 * texto continua na tela pra selecionar). "Copiado" volta a "Copiar" depois de dois segundos.
 */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const hydrated = useHydrated();
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (status === 'idle') return;
    const timer = setTimeout(() => setStatus('idle'), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  if (!hydrated) return null;

  return (
    <>
      <Button
        type="button"
        variant="soft"
        size="inline"
        className="w-fit shrink-0 px-4"
        aria-label={`Copiar ${label}`}
        onClick={() => {
          const done = () => setStatus('copied');
          const fallback = () => setStatus(copyWithSelection(text) ? 'copied' : 'failed');
          if (navigator.clipboard?.writeText)
            navigator.clipboard.writeText(text).then(done, fallback);
          else fallback();
        }}
      >
        {/* O check entra crescendo de leve: confirma que copiou sem tirar o olho do botão. */}
        {status === 'copied' ? (
          <Check
            aria-hidden="true"
            className="transition-[opacity,scale] duration-150 ease-fluid starting:opacity-0 motion-safe:starting:scale-80"
          />
        ) : (
          <Copy aria-hidden="true" />
        )}
        {status === 'copied' ? 'Copiado' : status === 'failed' ? 'Não copiou' : 'Copiar'}
      </Button>
      <LiveRegion>
        {status === 'copied'
          ? `${label} copiado.`
          : status === 'failed'
            ? 'Não deu pra copiar.'
            : null}
      </LiveRegion>
    </>
  );
}
