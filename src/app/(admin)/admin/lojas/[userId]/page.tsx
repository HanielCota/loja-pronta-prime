import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { adminCard } from '@/features/admin/components/admin-card';
import { ADMIN_STORE_STATUS_LABELS } from '@/features/automatic-store/store-approval';
import { STORE_SETUPS_PATH } from '@/features/automatic-store/store-approval-paths';
import { readStoreSetup } from '@/features/automatic-store/server/approval';
import {
  approveStoreSetupAction,
  changeStoreTemplateAction,
} from '@/features/automatic-store/server/approval-actions';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { formatCentsBRL } from '@/lib/format-money';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Loja automática' };

const results: Record<string, { text: string; error?: true }> = {
  aprovada: { text: 'Loja aprovada. A publicação na Shopee começou.' },
  'modelo-trocado': {
    text: 'Modelo trocado. Os produtos novos aparecem aqui assim que a montagem terminar.',
  },
  'modelo-invalido': { text: 'Escolha um modelo da lista.', error: true },
  indisponivel: {
    text: 'A loja mudou de situação. Confira a página e tente de novo.',
    error: true,
  },
};

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

export default async function StoreSetupPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { userId: rawId } = await params;
  const userId = decodeURIComponent(rawId);
  await requireStaff(`${STORE_SETUPS_PATH}/${rawId}`, 'stores.deliver');
  const store = await readStoreSetup(userId);
  if (!store) notFound();
  const result = results[getParam((await searchParams).resultado) ?? ''];
  const waiting = store.status === 'awaiting_approval';

  return (
    <AdminPage
      title={store.request?.profile?.name ?? store.name}
      intro={`${store.name} · ${store.email}`}
      backLink={{ href: STORE_SETUPS_PATH, label: 'Lojas automáticas' }}
    >
      {result ? (
        result.error ? (
          <p role="alert" className="text-body text-destructive">
            {result.text}
          </p>
        ) : (
          <output className="block text-body">{result.text}</output>
        )
      ) : null}
      <section className={`${adminCard} gap-3`} aria-labelledby="store-status">
        <h2 id="store-status" className="text-title font-semibold">
          {ADMIN_STORE_STATUS_LABELS[store.status]}
        </h2>
        {store.status === 'waiting_customer' ? (
          <p className="text-body text-muted-foreground">
            A cliente precisa aceitar a publicação e ligar a loja dela na Shopee em Minha loja. Só
            ela pode autorizar a Shopee.
          </p>
        ) : null}
        {store.setupError ? (
          <p className="text-body text-muted-foreground">
            Último erro do SellBridge: <span className="font-mono">{store.setupError}</span>
          </p>
        ) : null}
        {store.approvedAt ? (
          <p className="text-body text-muted-foreground">
            Aprovada em {dateTime.format(store.approvedAt)}
            {store.approverName ? ` por ${store.approverName}` : ''}.
          </p>
        ) : null}
        {store.shopUrl ? (
          <Button asChild variant="soft" className="w-fit">
            <a href={store.shopUrl}>Abrir loja na Shopee</a>
          </Button>
        ) : null}
      </section>
      {store.request ? (
        <section className={`${adminCard} gap-3`} aria-labelledby="store-content">
          <h2 id="store-content" className="text-title font-semibold">
            O que vai para a Shopee
          </h2>
          {store.request.profile?.description ? (
            <p className="text-body wrap-anywhere">{store.request.profile.description}</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {store.request.products.map((product) => (
              <li
                key={product.productId}
                className="flex flex-col gap-1 border-t border-border pt-2 sm:flex-row sm:justify-between sm:gap-4"
              >
                <span className="text-body wrap-anywhere">{product.title}</span>
                <span className="text-body font-semibold">
                  {formatCentsBRL(product.priceCents)}
                </span>
              </li>
            ))}
          </ul>
          {waiting ? (
            <form action={approveStoreSetupAction}>
              <input type="hidden" name="userId" value={store.userId} />
              <Button>Aprovar e publicar</Button>
            </form>
          ) : null}
        </section>
      ) : null}
      {store.canChangeTemplate && store.templates.length ? (
        <section className={`${adminCard} gap-3`} aria-labelledby="store-template">
          <h2 id="store-template" className="text-title font-semibold">
            Trocar o modelo da loja
          </h2>
          <p className="text-body text-muted-foreground">
            Os produtos são montados de novo com o modelo escolhido. A marca da cliente continua a
            mesma.
          </p>
          <form action={changeStoreTemplateAction} className="flex flex-col gap-4">
            <input type="hidden" name="userId" value={store.userId} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="templateId">Modelo</Label>
              <Select id="templateId" name="templateId" defaultValue={store.templateId ?? ''}>
                {store.templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.niche} · {template.storeName}
                  </option>
                ))}
              </Select>
            </div>
            <Button variant="soft" className="w-fit">
              Trocar modelo
            </Button>
          </form>
        </section>
      ) : null}
    </AdminPage>
  );
}
