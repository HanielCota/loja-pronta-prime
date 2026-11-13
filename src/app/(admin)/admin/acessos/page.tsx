import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, ChevronDown, CircleCheck, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { ProductAccessManager } from '@/features/admin/components/product-access-manager';
import { productLabel } from '@/features/admin/account-labels';
import { requireAdmin } from '@/features/admin/server/access';
import { getRecentProductAccessEvents } from '@/features/admin/server/actions';
import {
  listUndatedManualGrants,
  MANUAL_ACCESS_REVIEW_PAGE_SIZE,
} from '@/features/admin/server/manual-access-review';
import { adminCard } from '@/features/admin/components/admin-card';
import { statusBadge } from '@/features/member/components/area-shell';
import { formatAccessDate } from '@/features/products/access-validity';
import { parsePageNumber, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Acessos das alunas · Administração' };

const accessCard = cn(adminCard, '@container gap-5');
const accountLink =
  '-mx-2 min-h-11 min-w-0 rounded-2xl px-2 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const productBadge =
  'inline-flex w-fit rounded-full bg-primary-soft px-3 py-1 text-sm font-medium text-link forced-colors:border forced-colors:border-[CanvasText]';
const reviewPreviewSize = 4;
const eventDate = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const numberFormat = new Intl.NumberFormat('pt-BR');
const reviewHref = (target: number) => `/admin/acessos?page=${target}#access-review`;

function ReviewEntries({
  rows,
}: {
  rows: Awaited<ReturnType<typeof listUndatedManualGrants>>['rows'];
}) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={`${row.userId}-${row.product}`}>
          <Link
            className={cn(accountLink, 'group flex items-center justify-between gap-2 py-3')}
            href={`/admin/contas/${encodeURIComponent(row.userId)}`}
          >
            <span className="flex min-w-0 flex-col items-start gap-1 wrap-anywhere">
              <span className="text-body font-semibold text-link group-hover:underline">
                {row.name}
              </span>
              <span className="text-sm text-muted-foreground">{row.email}</span>
              <span className={cn(productBadge, 'mt-1')}>{productLabel(row.product)}</span>
            </span>
            <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-link rtl:rotate-180" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function AdminProductAccessPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/acessos');
  const { page: requestedPage } = await searchParams;
  const [events, review] = await Promise.all([
    getRecentProductAccessEvents(),
    listUndatedManualGrants(requestedPage),
  ]);
  // A página já vem limitada à última que existe, na mesma leitura da contagem.
  const { page } = review;
  const pages = Math.max(1, Math.ceil(review.total / MANUAL_ACCESS_REVIEW_PAGE_SIZE));
  const remainingRows = review.rows.slice(reviewPreviewSize);

  if (parsePageNumber(requestedPage) > page) {
    redirect(reviewHref(page));
  }

  return (
    <AdminPage
      title="Acessos das alunas"
      intro="Libere ou remova o acesso aos produtos e acompanhe as mudanças no painel."
    >
      <div className="@container">
        <div className="grid gap-6 @min-[56rem]:grid-cols-2">
          <section aria-labelledby="change-access" className={accessCard}>
            <h2 className="text-headline font-semibold" id="change-access">
              Alterar acesso
            </h2>
            <ProductAccessManager standalone />
          </section>

          <section aria-labelledby="access-review" className={accessCard}>
            <div className="flex items-start justify-between gap-3">
              <h2 id="access-review" className="scroll-mt-6 text-headline font-semibold">
                Acessos antigos para revisar
                <span className="sr-only"> ({numberFormat.format(review.total)})</span>
              </h2>
              <span
                aria-hidden="true"
                className={cn(
                  'rounded-full px-3 py-1 text-sm font-semibold tabular-nums',
                  review.total > 0 ? 'bg-primary-soft text-link' : 'bg-muted text-muted-foreground',
                )}
              >
                {numberFormat.format(review.total)}
              </span>
            </div>
            {review.rows.length > 0 ? (
              <div className="flex flex-col gap-3">
                <p className="text-body text-muted-foreground">
                  Confira a compra e defina o prazo na conta da aluna. Até lá, o acesso continua
                  ativo.
                </p>
                <div className="border-t border-border">
                  <ReviewEntries rows={review.rows.slice(0, reviewPreviewSize)} />
                  {remainingRows.length > 0 ? (
                    <details className="group border-t border-border">
                      <summary className="-mx-2 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-2 py-2 text-sm font-semibold text-link outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                        <span className="group-open:hidden">
                          {remainingRows.length === 1
                            ? 'Mostrar mais 1 acesso'
                            : `Mostrar mais ${numberFormat.format(remainingRows.length)} acessos`}
                        </span>
                        <span className="hidden group-open:inline">Mostrar menos</span>
                        <ChevronDown
                          aria-hidden="true"
                          className="size-5 shrink-0 group-open:rotate-180"
                        />
                      </summary>
                      <ReviewEntries rows={remainingRows} />
                    </details>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-2xl bg-muted p-4 text-body text-muted-foreground">
                <CircleCheck
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-progress-text"
                />
                <p>Nenhum acesso antigo sem vencimento.</p>
              </div>
            )}
            {pages > 1 ? (
              <nav
                aria-label="Páginas dos acessos para revisar"
                className="grid grid-cols-3 items-center gap-x-2 border-t border-border pt-3"
              >
                {page > 1 ? (
                  <Button
                    asChild
                    className="col-start-1 row-start-1 justify-self-start whitespace-normal"
                    size="inline"
                    variant="link"
                  >
                    <Link href={reviewHref(page - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                <p className="col-start-2 row-start-1 text-center text-sm wrap-anywhere text-muted-foreground tabular-nums">
                  Página {numberFormat.format(page)} de {numberFormat.format(pages)}
                </p>
                {page < pages ? (
                  <Button
                    asChild
                    className="col-start-3 row-start-1 justify-self-end whitespace-normal"
                    size="inline"
                    variant="link"
                  >
                    <Link href={reviewHref(page + 1)}>Próxima</Link>
                  </Button>
                ) : null}
              </nav>
            ) : null}
          </section>
        </div>
      </div>

      <section aria-labelledby="access-history" className={accessCard}>
        <h2 id="access-history" className="text-headline font-semibold">
          Alterações recentes
        </h2>
        {events.length > 0 ? (
          <ol className="divide-y divide-border border-t border-border">
            {events.map((event) => {
              const expiredWhenRecorded =
                event.action === 'granted' && event.expiresAt && event.expiresAt <= event.createdAt;
              const change =
                event.action === 'revoked'
                  ? 'Acesso removido'
                  : expiredWhenRecorded
                    ? 'Prazo vencido registrado'
                    : 'Acesso liberado';

              return (
                <li
                  className="grid min-w-0 items-start gap-x-6 gap-y-3 py-4 wrap-anywhere last:pb-0 @min-[50rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto]"
                  key={event.id}
                >
                  <Link
                    className={cn(
                      accountLink,
                      'group flex max-w-full flex-col justify-center gap-1 justify-self-start py-1',
                    )}
                    href={`/admin/contas/${encodeURIComponent(event.targetUserId)}`}
                  >
                    <span className="text-body font-semibold text-link group-hover:underline">
                      {event.name}
                    </span>
                    <span className="text-sm text-muted-foreground">{event.email}</span>
                  </Link>
                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={statusBadge}>{change}</span>
                      <span className={productBadge}>{productLabel(event.product)}</span>
                    </div>
                    <p className="text-body text-muted-foreground">{event.reason}</p>
                    {event.expiresAt ? (
                      <p className="text-sm text-muted-foreground">
                        Prazo registrado até{' '}
                        <time dateTime={event.expiresAt.toISOString()}>
                          {formatAccessDate(event.expiresAt)}
                        </time>
                      </p>
                    ) : null}
                  </div>
                  <time
                    className="text-sm text-muted-foreground tabular-nums @min-[50rem]:pt-1.5 @min-[50rem]:text-end"
                    dateTime={event.createdAt.toISOString()}
                  >
                    {eventDate.format(event.createdAt)}
                  </time>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="flex items-start gap-3 rounded-2xl bg-muted p-4 text-body text-muted-foreground">
            <History aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <p>Nenhuma alteração registrada ainda.</p>
          </div>
        )}
      </section>
    </AdminPage>
  );
}
