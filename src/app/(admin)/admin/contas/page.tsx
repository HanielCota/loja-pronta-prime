import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Search, UserPlus } from 'lucide-react';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { AccountsList } from '@/features/admin/components/accounts-list';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { hasAdminRole } from '@/features/admin/access';
import { requireAdmin } from '@/features/admin/server/access';
import {
  ACCOUNTS_PAGE_SIZE,
  ACCOUNTS_QUERY_LIMIT,
  listAccounts,
} from '@/features/admin/server/accounts';
import { parsePageNumber, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Contas · Administração' };

const numberFormat = new Intl.NumberFormat('pt-BR');
const accountsCard = cn(adminCard, 'gap-5');

export default async function AdminAccountsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/contas');
  const params = await searchParams;
  const requestedPage = parsePageNumber(params.pagina);
  // Contagem, página e linhas saem da mesma leitura: a página já vem limitada à última que existe.
  const {
    accounts,
    total,
    page,
    query: q,
  } = await listAccounts({ query: params.q, page: params.pagina });
  const pages = Math.max(1, Math.ceil(total / ACCOUNTS_PAGE_SIZE));
  const pageHref = (target: number) =>
    `/admin/contas?${new URLSearchParams({ ...(q ? { q } : {}), pagina: String(target) })}`;

  if (requestedPage > page) {
    redirect(pageHref(page));
  }

  const count = `${numberFormat.format(total)} ${q ? 'encontrada' : 'conta'}${total === 1 ? '' : 's'}`;
  const rows = accounts.map((account) => ({
    ...account,
    href: `/admin/contas/${account.id}`,
    admin: hasAdminRole(account.role),
  }));

  return (
    <AdminPage
      centerActions
      title="Contas"
      intro="Abra uma conta para editar os dados, liberar produtos ou bloquear o acesso."
      actions={
        <Button asChild className="sm:w-auto">
          <Link href="/admin/contas/nova">
            <UserPlus aria-hidden="true" />
            Criar conta
          </Link>
        </Button>
      }
    >
      <search aria-label="Contas" className={accountsCard}>
        <form
          action="/admin/contas"
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          method="get"
        >
          <FloatingLabelInput
            defaultValue={q}
            id="accounts-search"
            key={q}
            label="Buscar por nome ou email"
            maxLength={ACCOUNTS_QUERY_LIMIT}
            name="q"
            type="search"
          />
          <Button className="sm:w-auto" type="submit" variant="soft">
            <Search aria-hidden="true" />
            Buscar
          </Button>
        </form>
      </search>

      <section aria-labelledby="accounts-list" className={cn(accountsCard, '@container')}>
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-headline font-semibold tabular-nums" id="accounts-list">
            {count}
          </h2>
          {q ? (
            <Button asChild className="ms-auto" size="inline" variant="link">
              <Link href="/admin/contas">Limpar busca</Link>
            </Button>
          ) : null}
        </div>
        {rows.length > 0 ? (
          <AccountsList rows={rows} />
        ) : (
          <p className="border-t border-border pt-4 text-body text-muted-foreground">
            {q
              ? 'Nenhuma conta encontrada. Tente outro nome ou email.'
              : 'Nenhuma conta cadastrada.'}
          </p>
        )}

        {pages > 1 ? (
          <nav
            aria-label="Páginas"
            className="grid grid-cols-3 items-center gap-x-2 border-t border-border pt-4"
          >
            {page > 1 ? (
              <Button
                asChild
                className="col-start-1 row-start-1 justify-self-start wrap-anywhere whitespace-normal"
                size="inline"
                variant="link"
              >
                <Link href={pageHref(page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            <p className="col-start-2 row-start-1 text-center text-sm wrap-anywhere text-muted-foreground tabular-nums">
              Página {numberFormat.format(page)} de {numberFormat.format(pages)}
            </p>
            {page < pages ? (
              <Button
                asChild
                className="col-start-3 row-start-1 justify-self-end wrap-anywhere whitespace-normal"
                size="inline"
                variant="link"
              >
                <Link href={pageHref(page + 1)}>Próxima</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </AdminPage>
  );
}
