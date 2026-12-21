import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import {
  AlertCircle,
  Check,
  ExternalLink,
  LayoutTemplate,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectMenu } from '@/components/ui/select-menu';
import { AdminDisclosureSummary } from '@/features/admin/components/admin-disclosure-summary';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { adminCard } from '@/features/admin/components/admin-card';
import {
  StoreInitial,
  StoreStatusPill,
  StoreSteps,
} from '@/features/automatic-store/components/store-status';
import {
  ADMIN_STORE_STATUS_HINTS,
  SETUP_ITEM_LABELS,
  storeSteps,
} from '@/features/automatic-store/store-approval';
import { STORE_SETUPS_PATH } from '@/features/automatic-store/store-approval-paths';
import { readStoreSetup } from '@/features/automatic-store/server/approval';
import {
  approveStoreSetupAction,
  changeStoreTemplateAction,
  retryStoreSetupAction,
} from '@/features/automatic-store/server/approval-actions';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { formatCentsBRL } from '@/lib/format-money';
import { getParam, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Loja automática' };

const results: Record<string, { text: string; error?: true }> = {
  aprovada: { text: 'Loja aprovada. A publicação na Shopee começou.' },
  'modelo-trocado': {
    text: 'Modelo trocado. Os produtos novos aparecem aqui assim que a montagem terminar.',
  },
  'modelo-invalido': { text: 'Escolha um modelo da lista.', error: true },
  'nova-tentativa': { text: 'Nova tentativa enviada. Os produtos estão indo para a Shopee.' },
  'catalogo-indisponivel': {
    text: 'Não deu para montar os produtos agora. O fornecedor pode estar fora do ar ou sem os produtos do modelo. Tente de novo mais tarde.',
    error: true,
  },
  'sem-conexao': {
    text: 'A conexão com o SellBridge ainda não está configurada. Não dá para tentar de novo agora.',
    error: true,
  },
  'nada-pendente': {
    text: 'Todos os produtos já estão na Shopee. Não há nada para enviar de novo.',
    error: true,
  },
  indisponivel: {
    text: 'A loja mudou de situação. Confira a página e tente de novo.',
    error: true,
  },
  'pedido-mudou': {
    text: 'A marca ou os produtos mudaram depois que você abriu a página. Confira de novo antes de aprovar.',
    error: true,
  },
  'sem-acesso': {
    text: 'Nada mudou: sua sessão ou seu acesso mudou. Entre de novo e tente outra vez.',
    error: true,
  },
};

/** O id vem da URL: um `%` solto não pode virar erro 500. */
function decodedUserId(rawId: string) {
  try {
    return decodeURIComponent(rawId);
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
}

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** Linha de informação: rótulo em cima, valor embaixo, como nos Ajustes. */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-body wrap-anywhere">{children}</dd>
    </div>
  );
}

export default async function StoreSetupPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { userId: rawId } = await params;
  await requireStaff(`${STORE_SETUPS_PATH}/${rawId}`, 'stores.deliver');
  const userId = decodedUserId(rawId);
  if (userId === null) notFound();
  const store = await readStoreSetup(userId);
  if (!store) notFound();
  const result = results[getParam((await searchParams).resultado) ?? ''];
  const waiting = store.status === 'awaiting_approval';
  const storeName = store.storeName ?? store.name;
  const products = store.request?.products ?? [];
  const template = store.templates.find((item) => item.id === store.templateId);

  return (
    <AdminPage
      title={storeName}
      intro={`Loja de ${store.name}`}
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

      {/* O topo responde "em que pé está e o que eu faço agora", com a única ação da tela. */}
      <section aria-labelledby="store-status" className={cn(adminCard, '@container gap-5')}>
        <div className="flex items-start gap-4">
          <StoreInitial name={storeName} className="hidden size-16 @min-[28rem]:flex" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h2 id="store-status" className="sr-only">
              Situação da loja
            </h2>
            <StoreStatusPill status={store.status} />
            <p className="text-body text-pretty">{ADMIN_STORE_STATUS_HINTS[store.status]}</p>
          </div>
        </div>
        <StoreSteps steps={storeSteps(store.status)} />
        {store.setupError ? (
          <div className="flex flex-col gap-1 rounded-2xl bg-destructive-soft p-4 forced-colors:border forced-colors:border-[CanvasText]">
            <p className="text-body font-semibold text-destructive">Motivo informado</p>
            <p className="font-mono text-sm wrap-anywhere">{store.setupError}</p>
          </div>
        ) : null}
        {waiting ? (
          <form action={approveStoreSetupAction}>
            <input type="hidden" name="userId" value={store.userId} />
            {/* A versão do pedido mostrado: aprova só o que foi conferido aqui. */}
            <input type="hidden" name="revision" value={store.requestRevision ?? ''} />
            <Button className="@min-[36rem]:w-auto @min-[36rem]:px-8">
              <Check aria-hidden="true" className="size-5" />
              Aprovar e publicar
            </Button>
          </form>
        ) : null}
        {store.canRetry ? (
          <form action={retryStoreSetupAction} className="flex flex-col gap-2">
            <input type="hidden" name="userId" value={store.userId} />
            <Button className="@min-[36rem]:w-auto @min-[36rem]:px-8">
              <RotateCcw aria-hidden="true" className="size-5" />
              Tentar de novo
            </Button>
            <p className="text-sm text-muted-foreground">
              Os produtos são montados de novo com o catálogo atual. O que já foi publicado não é
              enviado outra vez.
            </p>
          </form>
        ) : null}
      </section>

      <div className="@container">
        <div className="grid items-start gap-4 @min-[56rem]:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="store-content" className={cn(adminCard, 'gap-5')}>
            <div className="flex flex-col gap-1">
              <h2 id="store-content" className="text-title font-semibold">
                {!store.request && store.items.length
                  ? 'Produtos na Shopee'
                  : 'O que vai para a Shopee'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {!store.request && store.items.length
                  ? 'O que a Shopee respondeu para cada produto.'
                  : 'A marca da cliente e os produtos do fornecedor, com o preço de venda.'}
              </p>
            </div>
            {store.request ? (
              <>
                <div className="flex flex-col gap-2 rounded-2xl bg-muted p-4 forced-colors:border forced-colors:border-[CanvasText]">
                  <p className="text-title font-semibold wrap-anywhere">{storeName}</p>
                  {store.request.profile?.description ? (
                    <p className="text-body text-pretty wrap-anywhere text-muted-foreground">
                      {store.request.profile.description}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-body font-semibold">
                    {products.length === 1 ? '1 produto' : `${products.length} produtos`}
                  </h3>
                  {/* Safari drops the list semantics when the list markers are hidden. */}
                  {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles */}
                  <ol role="list" className="flex flex-col">
                    {products.map((product, index) => (
                      <li
                        key={product.productId}
                        className="flex items-center gap-3 border-t border-border py-3 first:border-t-0"
                      >
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground tabular-nums"
                        >
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1 text-body wrap-anywhere">
                          {product.title}
                        </span>
                        <span className="shrink-0 text-body font-semibold tabular-nums">
                          {formatCentsBRL(product.priceCents)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            ) : store.items.length ? (
              // Já enviada: o pedido foi apagado, e cada produto mostra o que a Shopee respondeu.
              // oxlint-disable-next-line jsx-a11y/no-redundant-roles
              <ul role="list" className="flex flex-col">
                {store.items.map((item) => (
                  <li
                    key={item.productId}
                    className="flex flex-col gap-1 border-t border-border py-3 first:border-t-0 @min-[28rem]:flex-row @min-[28rem]:items-center @min-[28rem]:gap-3"
                  >
                    <span className="min-w-0 flex-1 text-body wrap-anywhere">{item.title}</span>
                    <span
                      className={cn(
                        'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold forced-colors:border forced-colors:border-[CanvasText]',
                        item.status === 'published'
                          ? 'bg-progress/5 text-progress-text dark:bg-progress/10'
                          : item.status === 'failed'
                            ? 'bg-destructive-soft text-destructive'
                            : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {item.status === 'published' ? (
                        <Check aria-hidden="true" className="size-4" />
                      ) : item.status === 'failed' ? (
                        <AlertCircle aria-hidden="true" className="size-4" />
                      ) : null}
                      {SETUP_ITEM_LABELS[item.status]}
                      {item.status === 'failed' && item.code ? (
                        <span className="font-mono font-normal">· {item.code}</span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border border-dashed border-border p-6 text-center text-body text-muted-foreground">
                A loja aparece aqui depois que a cliente liga a Shopee e a plataforma termina de
                montar.
              </p>
            )}
          </section>

          <div className="flex flex-col gap-4">
            <section aria-labelledby="store-customer" className={cn(adminCard, 'gap-4')}>
              <h2 id="store-customer" className="text-title font-semibold">
                Cliente
              </h2>
              <dl className="flex flex-col">
                <InfoRow label="Nome">{store.name}</InfoRow>
                <InfoRow label="E-mail">{store.email}</InfoRow>
                {store.approvedAt ? (
                  <InfoRow label="Aprovação">
                    {dateTime.format(store.approvedAt)}
                    {store.approverName ? `, por ${store.approverName}` : ''}
                  </InfoRow>
                ) : null}
              </dl>
              {store.shopUrl ? (
                <Button asChild variant="soft">
                  <a href={store.shopUrl} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden="true" className="size-5" />
                    Abrir loja na Shopee
                  </a>
                </Button>
              ) : null}
            </section>

            <section aria-labelledby="store-template" className={cn(adminCard, 'gap-4')}>
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-link forced-colors:border forced-colors:border-[CanvasText]"
                >
                  <LayoutTemplate className="size-5" />
                </span>
                <div className="flex min-w-0 flex-col">
                  <h2 id="store-template" className="text-body font-semibold">
                    Modelo da loja
                  </h2>
                  <p className="text-sm wrap-anywhere text-muted-foreground">
                    {template
                      ? `${template.niche} · ${template.storeName}`
                      : 'Escolhido pela plataforma'}
                  </p>
                </div>
              </div>
              {store.canChangeTemplate && store.templates.length ? (
                <details className="group/admin-disclosure border-t border-border pt-2">
                  <AdminDisclosureSummary icon={RefreshCw}>Trocar modelo</AdminDisclosureSummary>
                  <form action={changeStoreTemplateAction} className="flex flex-col gap-4 pt-3">
                    <input type="hidden" name="userId" value={store.userId} />
                    <label htmlFor="templateId" className="flex flex-col gap-2 text-body">
                      Novo modelo
                      <SelectMenu
                        id="templateId"
                        name="templateId"
                        defaultValue={store.templateId ?? ''}
                        required
                      >
                        {store.templateId ? null : <option value="">Escolha um modelo</option>}
                        {store.templates.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.niche} · {item.storeName}
                          </option>
                        ))}
                      </SelectMenu>
                    </label>
                    <p className="text-sm text-muted-foreground">
                      Os produtos são montados de novo. A marca da cliente continua a mesma.
                    </p>
                    <Button variant="soft">Trocar modelo</Button>
                  </form>
                </details>
              ) : null}
            </section>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
