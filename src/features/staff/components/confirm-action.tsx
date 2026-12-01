'use client';

import { useRef, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';

/**
 * Ação da equipe que muda a vida de alguém num clique só (encerrar o chamado de uma aluna, tirar
 * uma atendente do ar): o botão abre a explicação e só então aparece o botão que faz de verdade.
 * É um `<details>` de propósito — sem JavaScript ele continua abrindo, e o próprio título fecha.
 */
export function ConfirmAction({
  label,
  title,
  description,
  variant = 'ghost',
  cancelLabel = 'Cancelar',
  children,
}: {
  label: string;
  title: string;
  description: string;
  variant?: 'ghost' | 'soft' | 'destructive';
  cancelLabel?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const hydrated = useHydrated();

  return (
    <details ref={box} data-instant-disclosure className="group w-fit max-w-full">
      <Button
        asChild
        variant={variant}
        size="inline"
        className="w-fit max-w-full cursor-pointer list-none px-4 whitespace-normal [&::-webkit-details-marker]:hidden"
      >
        <summary ref={trigger}>
          {label}
          <ChevronDownIcon aria-hidden="true" className="group-open:rotate-180" />
        </summary>
      </Button>
      <div className="mt-2 flex flex-col gap-3 rounded-2xl bg-muted p-4">
        <p className="text-body font-semibold">{title}</p>
        <p className="text-body text-muted-foreground">{description}</p>
        <div className="flex flex-wrap items-center gap-3">
          {children}
          {hydrated ? (
            <Button
              type="button"
              variant="ghost"
              size="inline"
              className="w-fit px-4"
              onClick={() => {
                box.current?.removeAttribute('open');
                trigger.current?.focus();
              }}
            >
              {cancelLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </details>
  );
}
