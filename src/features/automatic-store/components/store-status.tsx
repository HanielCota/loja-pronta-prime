import { AlertCircle, Check, CircleDot, Clock, Loader, Store, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ADMIN_STORE_STATUS_LABELS,
  ADMIN_STORE_STATUS_TONES,
  STORE_STEP_STATE_LABELS,
  type AdminStoreStatus,
  type AdminStoreTone,
  type StoreStep,
} from '../store-approval';

const toneClasses: Readonly<Record<AdminStoreTone, string>> = {
  action: 'bg-primary-soft text-link',
  success: 'bg-progress/5 text-progress-text dark:bg-progress/10',
  danger: 'bg-destructive-soft text-destructive',
  neutral: 'bg-muted text-muted-foreground',
};

const statusIcons: Readonly<Record<AdminStoreStatus, LucideIcon>> = {
  preparing: Loader,
  needs_support: AlertCircle,
  waiting_customer: Clock,
  awaiting_approval: CircleDot,
  building: Loader,
  live: Check,
  failed: AlertCircle,
};

/** Etiqueta da situação da loja: ícone e texto, a cor só reforça. */
export function StoreStatusPill({ status }: { status: AdminStoreStatus }) {
  const Icon = statusIcons[status];
  return (
    <span
      className={cn(
        'inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold forced-colors:border forced-colors:border-[CanvasText]',
        toneClasses[ADMIN_STORE_STATUS_TONES[status]],
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {ADMIN_STORE_STATUS_LABELS[status]}
    </span>
  );
}

/** O círculo com a inicial da loja, no lugar de uma foto que ainda não existe. */
export function StoreInitial({ name, className }: { name: string; className?: string }) {
  const letter = name.trim().charAt(0).toLocaleUpperCase('pt-BR');
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-title font-semibold text-link forced-colors:border forced-colors:border-[CanvasText]',
        className,
      )}
    >
      {letter || <Store className="size-5" />}
    </span>
  );
}

const stepCircle: Readonly<Record<StoreStep['state'], string>> = {
  done: 'bg-progress/10 text-progress-text',
  current: 'bg-primary text-primary-foreground',
  next: 'border border-border text-muted-foreground',
  problem: 'bg-destructive-soft text-destructive',
};

/**
 * As quatro etapas, como o "Seu caminho" das alunas: número, nome e estado escritos. Uma lista
 * ordenada, então o leitor de tela ouve "1 de 4".
 */
export function StoreSteps({ steps }: { steps: readonly StoreStep[] }) {
  return (
    // Safari drops the list semantics when the list markers are hidden.
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles
    <ol role="list" className="grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-4">
      {steps.map((step, index) => (
        <li
          key={step.label}
          aria-current={step.state === 'current' ? 'step' : undefined}
          className={cn(
            'flex min-w-0 flex-col gap-2 rounded-2xl p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]',
            step.state === 'current' ? 'bg-primary-soft' : 'bg-muted',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex size-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums forced-colors:border forced-colors:border-[CanvasText]',
              stepCircle[step.state],
            )}
          >
            {step.state === 'done' ? (
              <Check className="size-4" />
            ) : step.state === 'problem' ? (
              <AlertCircle className="size-4" />
            ) : (
              index + 1
            )}
          </span>
          <span className="text-body font-semibold wrap-anywhere">{step.label}</span>
          <span
            className={cn(
              'text-sm',
              step.state === 'problem'
                ? 'text-destructive'
                : step.state === 'current'
                  ? 'text-link'
                  : 'text-muted-foreground',
            )}
          >
            {STORE_STEP_STATE_LABELS[step.state]}
          </span>
        </li>
      ))}
    </ol>
  );
}
