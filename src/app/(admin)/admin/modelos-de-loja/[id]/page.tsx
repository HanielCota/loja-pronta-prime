import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PackageSearch, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminDisclosureSummary } from '@/features/admin/components/admin-disclosure-summary';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { CopyButton } from '@/features/loja-pronta/components/copy-button';
import { ColorDot } from '@/features/loja-pronta/components/color-dot';
import { StoreTemplateForm } from '@/features/loja-pronta/components/store-template-form';
import {
  removeStoreTemplate,
  saveStoreTemplate,
} from '@/features/loja-pronta/server/store-template-actions';
import { getStoreTemplate } from '@/features/loja-pronta/server/store-templates';
import {
  STORE_TEMPLATE_PRODUCTS,
  STORE_TEMPLATES_PATH,
  storeTemplateColor,
  storeTemplateDiscountLabel,
} from '@/features/loja-pronta/store-templates';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Modelo de loja' };

/**
 * O modelo como a equipe usa na entrega: um resumo com o que copiar pra Shopee em cima, os
 * produtos logo abaixo e a edição recolhida no fim (mexer no modelo é raro; copiar é o dia a dia).
 */
export default async function StoreTemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  await requireStaff(`${STORE_TEMPLATES_PATH}/${id}`, 'stores.deliver');
  if (!z.uuid().safeParse(id).success) notFound();
  const [template, query] = await Promise.all([getStoreTemplate(id), searchParams]);
  if (!template) notFound();
  const productsHref = `${STORE_TEMPLATES_PATH}/${template.id}/produtos${
    template.supplierId ? `?fornecedor=${template.supplierId}` : ''
  }`;
  const color = storeTemplateColor(template.logoColor);
  const missing = STORE_TEMPLATE_PRODUCTS - template.products.length;

  return (
    <AdminPage
      title={template.storeName}
      intro={template.niche}
      backLink={{ href: STORE_TEMPLATES_PATH, label: 'Modelos de loja' }}
    >
      {getParam(query.resultado) === 'produtos' ? (
        <output className="text-body text-progress-text">Produtos salvos.</output>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section aria-labelledby="template-copy" className={`${adminCard} flex flex-col gap-5`}>
          <h2 id="template-copy" className="text-title font-semibold">
            Para a Shopee
          </h2>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-body font-semibold">Nome da loja</h3>
              <CopyButton text={template.storeName} label="nome da loja" />
            </div>
            <p className="rounded-2xl bg-muted px-4 py-3 text-body wrap-anywhere">
              {template.storeName}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-body font-semibold">Texto da loja</h3>
              <CopyButton text={template.description} label="texto da loja" />
            </div>
            <p className="rounded-2xl bg-muted px-4 py-3 text-body wrap-anywhere whitespace-pre-line">
              {template.description}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-body font-semibold">Logo</h3>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
              {template.logoStyle}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                {color ? <ColorDot color={color} /> : null}
                {template.logoColor}
              </span>
              {template.logoFeelings.length ? (
                <>
                  <span aria-hidden="true">·</span>
                  {template.logoFeelings.join(' e ')}
                </>
              ) : null}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-body font-semibold">Promoção</h3>
            <p className="text-body">{storeTemplateDiscountLabel(template.discountPercent)}</p>
          </div>
        </section>

        <section aria-labelledby="template-products" className={`${adminCard} flex flex-col gap-4`}>
          <div className="flex flex-col gap-1">
            <h2 id="template-products" className="text-title font-semibold">
              Produtos
            </h2>
            <p className="text-body text-muted-foreground">
              {template.supplierName
                ? `${template.supplierName} na SellBridge`
                : 'Ainda sem fornecedor.'}
            </p>
          </div>
          {template.products.length ? (
            <ol className="flex flex-col gap-2">
              {template.products.map((product, index) => (
                <li
                  key={product.id}
                  className="flex items-start gap-3 rounded-2xl bg-muted px-4 py-3 text-body"
                >
                  <span className="font-semibold text-muted-foreground tabular-nums">
                    {index + 1}.
                  </span>
                  <span className="min-w-0 wrap-anywhere">{product.title}</span>
                </li>
              ))}
            </ol>
          ) : null}
          {missing > 0 ? (
            <p className="text-body text-muted-foreground">
              {template.products.length
                ? `Dá pra escolher mais ${missing}.`
                : `Escolha até ${STORE_TEMPLATE_PRODUCTS} produtos de um fornecedor.`}
            </p>
          ) : null}
          <Button
            asChild
            variant={template.products.length ? 'soft' : 'default'}
            className="sm:w-fit"
          >
            <Link href={productsHref}>
              <PackageSearch aria-hidden="true" />
              {template.products.length ? 'Trocar produtos' : 'Escolher produtos'}
            </Link>
          </Button>
        </section>
      </div>

      <details className="group/admin-disclosure">
        <AdminDisclosureSummary icon={Pencil}>
          Editar a loja, o logo e a promoção
        </AdminDisclosureSummary>
        <div className="mt-4">
          <StoreTemplateForm
            id={template.id}
            saveAction={saveStoreTemplate}
            initial={{
              niche: template.niche,
              storeName: template.storeName,
              description: template.description,
              logoStyle: template.logoStyle,
              logoColor: template.logoColor,
              logoFeelings: template.logoFeelings,
              discountPercent: template.discountPercent ? String(template.discountPercent) : '',
            }}
          />
        </div>
      </details>

      <ConfirmAction
        label="Excluir modelo"
        title="Excluir este modelo?"
        description="O modelo some da lista e não dá pra desfazer. As lojas das alunas não mudam."
      >
        <form action={removeStoreTemplate}>
          <input type="hidden" name="id" value={template.id} />
          <Button type="submit" variant="destructive" size="inline" className="w-fit px-4">
            Excluir
          </Button>
        </form>
      </ConfirmAction>
    </AdminPage>
  );
}
