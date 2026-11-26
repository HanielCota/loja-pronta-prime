import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard, statusBadge } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import { SllBrandLogo } from '@/features/sll/components/sll-brand-logo';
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
  const canStartConnection = !summary.failed && !summary.connected && !summary.assembly;
  const title = summary.assembly?.name ?? 'Sua loja na Shopee';
  const badge = storeBadge(summary);
  const detail = storeDetail(summary, hasLojaPronta);

  return (
    <section
      aria-labelledby="sll-sua-loja"
      className={cn(panelCard, 'flex-row items-start gap-4 p-5 sm:gap-6 sm:p-6')}
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-muted sm:size-16">
        <SllBrandLogo brand="shopee" className="sm:size-8" />
      </span>
      <div className="flex min-w-0 flex-col items-start gap-2">
        <h2 id="sll-sua-loja" className="text-headline font-semibold text-foreground">
          {title}
        </h2>
        {detail ? <p className="text-body text-pretty text-muted-foreground">{detail}</p> : null}
        {badge && !canStartConnection ? <span className={statusBadge}>{badge}</span> : null}
        <Button asChild className="mt-1 w-fit max-w-full" variant="soft">
          <Link
            href={
              canStartConnection
                ? '/sll/minhas-lojas/adicionar?plataforma=shopee'
                : '/sll/minhas-lojas'
            }
          >
            {canStartConnection ? 'Conectar minha loja' : 'Ver minhas lojas'}
            <ArrowRight aria-hidden="true" />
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

  if (summary.connected) {
    return undefined;
  }

  return hasLojaPronta
    ? 'Conecte uma loja existente ou monte uma pela Loja Pronta.'
    : 'Depois de conectar, consulte os dados de vendas em Meu plano.';
}

function storeBadge(summary: SllStoreSummary): string | null {
  if (summary.failed) return null;
  if (summary.connected) return 'Shopee conectada';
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
  { slug: 'mentora-pri', label: 'Mentora Pri' },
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
  if (!tools.length) return null;

  return (
    <section aria-labelledby="sll-ferramentas" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 px-2">
        <h2 id="sll-ferramentas" className="text-body font-semibold text-foreground">
          Ferramentas
        </h2>
        <Link
          className="inline-flex min-h-11 items-center rounded-md text-body font-medium text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          href="/sll/recursos"
        >
          Ver todos os recursos
        </Link>
      </div>
      <ul className="grid auto-rows-fr grid-cols-2 gap-3 lg:grid-cols-4">
        {tools.map((tool) => (
          <li key={tool.id}>
            <Link
              className={cn(
                panelCard,
                'group h-full gap-3 p-4 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:scale-[0.98] motion-safe:transition-colors motion-safe:duration-150 motion-reduce:active:scale-100 sm:p-4',
              )}
              href={tool.href}
            >
              <SllRowIcon>
                <SllResourceIcon slug={tool.slug} groupKey={tool.groupKey} />
              </SllRowIcon>
              <span className="text-body font-semibold text-balance text-foreground">
                {tool.label}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
