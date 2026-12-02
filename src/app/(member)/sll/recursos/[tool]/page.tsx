import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { CalculatorForm } from '@/features/sll/tools/components/calculator-form';
import { PriceCalculatorForm } from '@/features/sll/tools/components/price-calculator-form';
import { CALCULATORS } from '@/features/sll/tools/catalog';
import { SHOPEE_FEES } from '@/features/sll/tools/fees';
import { cn } from '@/lib/utils';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tool: string }>;
}): Promise<Metadata> {
  const { tool } = await params;
  const calculator = Object.hasOwn(CALCULATORS, tool) ? CALCULATORS[tool] : undefined;
  return { title: calculator ? `${calculator.title} · SLL` : 'Calculadoras · SLL' };
}

export default async function CalculatorPage({
  params,
  searchParams,
}: {
  params: Promise<{ tool: string }>;
  searchParams: Promise<{ avancado?: string }>;
}) {
  const [{ tool }, { avancado }] = await Promise.all([params, searchParams]);
  const calculator = Object.hasOwn(CALCULATORS, tool) ? CALCULATORS[tool] : undefined;

  if (!calculator) {
    notFound();
  }

  const { products } = await requireSllResourceAccess(`/sll/recursos/${tool}`);
  const resources = await getSllPublishedResources();

  if (!resources.some((resource) => resource.slug === calculator.slug)) {
    notFound();
  }

  // A página de materiais só existe quando o recurso está publicado: sem ele, o link daria 404.
  const hasMaterials = resources.some(
    (resource) => resource.slug === 'materiais-sll' && resource.destination,
  );
  const permalink = `/sll/recursos/${tool}`;
  return (
    <SllPage
      hasChoice={products.length > 1}
      title={calculator.title}
      intro={calculator.intro}
      backLink={{ href: '/sll/recursos', label: 'Voltar aos recursos' }}
    >
      <div className="flex flex-col gap-6">
        {calculator.kind === 'price' ? (
          <>
            <PriceCalculatorForm permalink={permalink} />
            <details open={avancado === '1' || undefined} className={cn(panelCard, 'p-5 sm:p-6')}>
              <summary className="min-h-11 w-fit cursor-pointer rounded-sm py-2 text-body font-semibold text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Custos e taxas adicionais
              </summary>
              <p className="mt-2 mb-4 text-body text-muted-foreground">
                Inclua embalagem, frete, impostos, anúncios ou taxas próprias. Neste cálculo, a
                margem é um percentual do preço de venda.
              </p>
              <CalculatorForm kind="price" permalink={`${permalink}?avancado=1`} />
            </details>
          </>
        ) : (
          <CalculatorForm kind={calculator.kind} permalink={permalink} />
        )}
        <p className="text-sm text-muted-foreground">
          Taxas automáticas em vigor desde {SHOPEE_FEES.effectiveAt}, conferidas em{' '}
          {SHOPEE_FEES.checkedAt}.{' '}
          <a
            className="text-link underline underline-offset-4"
            href={SHOPEE_FEES.source}
            target="_blank"
            rel="noreferrer"
          >
            Ver política oficial da Shopee (nova aba)
          </a>
          . Se sua loja tiver condições diferentes, selecione taxas personalizadas. Impostos e
          campanhas são informados por você.
        </p>
        {hasMaterials ? (
          <Button asChild variant="soft" size="inline">
            <Link href="/sll/recursos/materiais">Guia e planilha de custos</Link>
          </Button>
        ) : null}
      </div>
    </SllPage>
  );
}
