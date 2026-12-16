import Link from 'next/link';
import { ArrowRight, ChevronRight, ShoppingBag, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard, statusBadge } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import { SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { SllResourceIcon } from '@/features/sll/components/sll-resource-icon';
import type { SllStoreSummary } from '@/features/sll/store-overview';

export function SllDashboardStoreCard({
  summary,
  hasLojaPronta,
}: {
  summary: SllStoreSummary;
  hasLojaPronta: boolean;
}) {
  const canStartConnection = !summary.failed && !summary.connection && !summary.assembly;
  const title = canStartConnection
    ? 'Conecte sua loja Shopee'
    : (summary.assembly?.name ?? 'Sua loja na Shopee');
  const badge = storeBadge(summary);
  const detail = storeDetail(summary, hasLojaPronta);

  return (
    <section
      aria-labelledby="sll-sua-loja"
      className="flex min-w-0 flex-col items-start gap-4 rounded-card border border-border/60 px-5 py-6 sm:flex-row sm:items-center sm:gap-8 lg:gap-12 lg:px-12 forced-colors:border-[CanvasText]"
    >
      <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-primary-soft text-link sm:size-24">
        <ShoppingBag aria-hidden="true" className="size-9 sm:size-14" />
      </span>
      <div className="min-w-0 space-y-3">
        <div className="space-y-1">
          {summary.assembly?.name ? (
            <p className="text-sm font-medium text-muted-foreground">Minha loja</p>
          ) : null}
          <h2
            id="sll-sua-loja"
            className="text-headline font-bold wrap-anywhere text-foreground sm:text-title"
          >
            {title}
          </h2>
        </div>
        {badge && !canStartConnection ? <span className={statusBadge}>{badge}</span> : null}
        {detail ? (
          <p className="max-w-[62ch] text-body text-pretty wrap-anywhere text-muted-foreground">
            {detail}
          </p>
        ) : null}
        <Button
          asChild
          className="w-fit max-w-full px-4"
          variant={canStartConnection ? 'default' : 'soft'}
        >
          <Link
            href={
              canStartConnection
                ? '/sll/minhas-lojas/adicionar?plataforma=shopee'
                : '/sll/minhas-lojas'
            }
          >
            {canStartConnection ? <Store aria-hidden="true" /> : null}
            {canStartConnection ? 'Conectar minha loja Shopee' : 'Ver minhas lojas'}
            {canStartConnection ? null : <ArrowRight aria-hidden="true" />}
          </Link>
        </Button>
      </div>
    </section>
  );
}

function storeDetail(summary: SllStoreSummary, hasLojaPronta: boolean): string | undefined {
  if (summary.failed) {
    return 'Não foi possível carregar a loja.';
  }

  if (summary.assembly) {
    return `Montagem: ${summary.assembly.phaseTitle}`;
  }

  if (summary.connection) {
    return summary.connected ? undefined : 'Abra Minhas Lojas para conferir a conexão.';
  }

  return hasLojaPronta
    ? 'Conecte uma loja existente ou monte uma pela Loja Pronta.'
    : 'Depois de conectar, consulte os dados de vendas em Meu plano.';
}

function storeBadge(summary: SllStoreSummary): string | null {
  if (summary.failed) {
    return null;
  }

  if (summary.connected) {
    return 'Shopee conectada';
  }

  if (summary.connection) {
    return 'Conexão precisa de atenção';
  }

  return 'Shopee não conectada';
}

type ShortcutResource = {
  id: string;
  slug: string;
  groupKey: string;
  title: string;
  href: string | null;
};

/** Selected shortcuts from the published SLL resources. */
const FEATURED_TOOLS: Array<{ slug: string; label: string }> = [
  { slug: 'calculadora-preco-shopee', label: 'Calcular preço' },
  { slug: 'simulador-descontos', label: 'Simular desconto' },
  { slug: 'materiais-sll', label: 'Materiais' },
];

/**
 * Atalhos pras ferramentas mais usadas. Só entra o que está publicado e tem endereço: um atalho
 * nunca vira link quebrado. Todas as outras continuam em Recursos.
 */
export function SllToolShortcuts({ resources }: { resources: ShortcutResource[] }) {
  const tools = FEATURED_TOOLS.flatMap(({ slug, label }) => {
    const resource = resources.find((item) => item.slug === slug && item.href);
    return resource?.href ? [{ ...resource, href: resource.href, label }] : [];
  });
  if (!tools.length) {
    return null;
  }

  return (
    <section aria-labelledby="sll-ferramentas" className="@container/tools flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="sll-ferramentas" className="text-headline font-semibold text-foreground">
          Ferramentas
        </h2>
        <Link
          className="inline-flex min-h-11 items-center rounded-md text-body font-medium text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          href="/sll/recursos"
        >
          Ver todos os recursos
        </Link>
      </div>
      <ul className="grid auto-rows-fr grid-cols-2 gap-3 @min-[52rem]/tools:grid-cols-3 @min-[52rem]/tools:gap-4">
        {tools.map((tool) => (
          <li
            key={tool.id}
            // No celular, o último cartão de uma conta ímpar ocupa a linha toda (sem buraco ao lado).
            className="odd:last:col-span-2 @min-[52rem]/tools:odd:last:col-span-1"
          >
            <Link
              className={cn(
                panelCard,
                'group h-full min-h-24 min-w-0 gap-3 p-4 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:scale-[0.98] motion-safe:transition-colors motion-safe:duration-150 motion-reduce:active:scale-100 sm:p-4 @min-[52rem]/tools:flex-row @min-[52rem]/tools:items-center',
              )}
              href={tool.href}
            >
              <SllRowIcon>
                <SllResourceIcon slug={tool.slug} groupKey={tool.groupKey} />
              </SllRowIcon>
              <span className="min-w-0 flex-1 text-body font-semibold text-balance wrap-anywhere text-foreground">
                {tool.label}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="hidden size-4 shrink-0 text-muted-foreground @min-[62rem]/tools:block"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
