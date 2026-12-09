import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, LayoutTemplate, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { ColorDot } from '@/features/loja-pronta/components/color-dot';
import { listStoreTemplates } from '@/features/loja-pronta/server/store-templates';
import {
  STORE_TEMPLATE_PRODUCTS,
  STORE_TEMPLATES_PATH,
  storeTemplateColor,
} from '@/features/loja-pronta/store-templates';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { getParam, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Modelos de loja' };

const results = new Map([
  ['criado', 'Modelo criado.'],
  ['excluido', 'Modelo excluído.'],
]);

/** O selo do cartão: completo, ou quantos produtos faltam. */
function productStatus(count: number) {
  if (count >= STORE_TEMPLATE_PRODUCTS) return { done: true, text: 'Completo' };
  const missing = STORE_TEMPLATE_PRODUCTS - count;
  return {
    done: false,
    text: count ? `Faltam ${missing} ${missing === 1 ? 'produto' : 'produtos'}` : 'Sem produtos',
  };
}

export default async function StoreTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireStaff(STORE_TEMPLATES_PATH, 'stores.deliver');
  const [templates, query] = await Promise.all([listStoreTemplates(), searchParams]);
  const result = results.get(getParam(query.resultado) ?? '');

  return (
    <AdminPage
      title="Modelos de loja"
      intro="Lojas prontas por nicho, pra copiar na hora de montar a entrega. As alunas não veem."
      actions={
        templates.length ? (
          <Button asChild className="sm:w-fit">
            <Link href={`${STORE_TEMPLATES_PATH}/novo`}>
              <Plus aria-hidden="true" />
              Novo modelo
            </Link>
          </Button>
        ) : null
      }
    >
      {result ? <output className="text-body text-progress-text">{result}</output> : null}
      {!templates.length ? (
        <section className={cn(adminCard, 'flex flex-col items-start gap-4')}>
          <LayoutTemplate aria-hidden="true" className="size-8 text-link" />
          <div className="flex flex-col gap-1">
            <h2 className="text-title font-semibold">Crie o primeiro modelo</h2>
            <p className="text-body text-muted-foreground">
              Um modelo junta o nome, o texto, o estilo do logo e até {STORE_TEMPLATE_PRODUCTS}{' '}
              produtos da SellBridge. Leva uns dois minutos.
            </p>
          </div>
          <Button asChild className="sm:w-fit">
            <Link href={`${STORE_TEMPLATES_PATH}/novo`}>
              <Plus aria-hidden="true" />
              Novo modelo
            </Link>
          </Button>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((template) => {
            const status = productStatus(template.products.length);
            const color = storeTemplateColor(template.logoColor);
            return (
              <li key={template.id} className={cn(adminCard, 'flex flex-col gap-3')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-body wrap-anywhere text-muted-foreground">{template.niche}</p>
                  <p
                    className={cn(
                      'rounded-full px-3 py-0.5 text-sm font-semibold',
                      status.done ? 'bg-primary-soft text-link' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {status.text}
                  </p>
                </div>
                <h2 className="text-title font-semibold wrap-anywhere">{template.storeName}</h2>
                <p className="flex flex-wrap items-center gap-x-2 text-body text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    {color ? <ColorDot color={color} /> : null}
                    {template.logoColor}
                  </span>
                  <span aria-hidden="true">·</span>
                  {template.logoStyle}
                </p>
                {template.supplierName ? (
                  <p className="text-body wrap-anywhere text-muted-foreground">
                    {template.supplierName}
                  </p>
                ) : null}
                <Button asChild variant="soft" className="mt-auto">
                  <Link href={`${STORE_TEMPLATES_PATH}/${template.id}`}>
                    Abrir modelo
                    <span className="sr-only"> {template.storeName}</span>
                    <ArrowRight aria-hidden="true" className="rtl:rotate-180" />
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </AdminPage>
  );
}
