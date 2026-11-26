import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { ProductId } from '@/config/products';
import { cn } from '@/lib/utils';
import { productLabel } from '../account-labels';
import { RowCellLink } from './row-cell-link';

type AccountListRow = {
  id: string;
  href: string;
  name: string;
  email: string;
  products: readonly ProductId[];
  banned: boolean | null;
  admin: boolean;
  createdAt: Date;
};

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const headerCell = 'border-b border-border py-3 pe-4 text-start font-semibold';
const rowCell = 'relative border-b border-border py-4 pe-4 align-top';

function Tag({
  tone,
  children,
}: {
  tone: 'product' | 'admin' | 'success' | 'danger';
  children: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full px-3 py-0.5 text-sm font-medium wrap-anywhere forced-colors:border forced-colors:border-[CanvasText]',
        tone === 'product' && 'bg-primary-soft text-link',
        tone === 'admin' && 'bg-role-admin-soft text-role-admin',
        tone === 'success' && 'bg-progress/5 text-progress-text dark:bg-progress/10',
        tone === 'danger' && 'bg-destructive-soft text-destructive',
      )}
    >
      {children}
    </span>
  );
}

function AccountProducts({ products }: { products: readonly ProductId[] }) {
  if (products.length === 0) {
    return <span className="text-sm text-muted-foreground">Sem produtos</span>;
  }

  return (
    <span className="flex flex-wrap gap-1.5">
      {products.map((product) => (
        <Tag key={product} tone="product">
          {productLabel(product)}
        </Tag>
      ))}
    </span>
  );
}

function AccountStatus({ admin, banned }: Pick<AccountListRow, 'admin' | 'banned'>) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Tag tone={banned ? 'danger' : 'success'}>{banned ? 'Bloqueada' : 'Ativa'}</Tag>
      {admin ? <Tag tone="admin">Admin</Tag> : null}
    </span>
  );
}

function AccountDate({ date }: { date: Date }) {
  return (
    <time className="text-sm text-muted-foreground tabular-nums" dateTime={date.toISOString()}>
      {dateFormat.format(date)}
    </time>
  );
}

export function AccountsList({ rows }: { rows: readonly AccountListRow[] }) {
  return (
    <>
      <div className="hidden @min-[44rem]:block">
        <table className="w-full table-fixed border-separate border-spacing-0 text-start text-body">
          <caption className="sr-only">Contas, produtos, situação e data de criação</caption>
          <colgroup>
            <col className="w-[39%]" />
            <col className="w-[29%]" />
            <col className="w-[18%]" />
            <col className="w-[14%]" />
          </colgroup>
          <thead className="sticky top-10 z-10 bg-card text-sm text-muted-foreground">
            <tr>
              <th className={headerCell} scope="col">
                Conta
              </th>
              <th className={headerCell} scope="col">
                Produtos
              </th>
              <th className={headerCell} scope="col">
                Situação
              </th>
              <th className={cn(headerCell, 'pe-0 text-end')} scope="col">
                Criada em
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((account) => (
              <tr
                className="hover:bg-muted has-[a:focus-visible]:bg-muted motion-safe:transition-colors motion-safe:duration-150 last:[&>*]:border-b-0"
                key={account.id}
              >
                <th className={cn(rowCell, 'text-start font-normal wrap-anywhere')} scope="row">
                  <Link
                    className="block scroll-mt-24 font-semibold text-link outline-none after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                    href={account.href}
                  >
                    {account.name}
                  </Link>
                  <span className="block text-sm text-muted-foreground">{account.email}</span>
                </th>
                <td className={rowCell}>
                  <AccountProducts products={account.products} />
                  <RowCellLink href={account.href} />
                </td>
                <td className={rowCell}>
                  <AccountStatus admin={account.admin} banned={account.banned} />
                  <RowCellLink href={account.href} />
                </td>
                <td className={cn(rowCell, 'pe-0 text-end')}>
                  <AccountDate date={account.createdAt} />
                  <RowCellLink href={account.href} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-border border-t border-border @min-[44rem]:hidden">
        {rows.map((account) => (
          <li key={account.id}>
            <Link
              className="-mx-2 grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-2xl px-2 py-4 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              href={account.href}
            >
              <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                <span className="text-body font-semibold text-link">{account.name}</span>
                <span className="text-sm text-muted-foreground">{account.email}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
              <dl className="col-span-2 grid min-w-0 grid-cols-2 gap-3 @min-[32rem]:grid-cols-3">
                <div className="col-span-2 flex flex-col gap-1 @min-[32rem]:col-span-1">
                  <dt className="text-sm font-semibold text-muted-foreground">Produtos</dt>
                  <dd>
                    <AccountProducts products={account.products} />
                  </dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="text-sm font-semibold text-muted-foreground">Situação</dt>
                  <dd>
                    <AccountStatus admin={account.admin} banned={account.banned} />
                  </dd>
                </div>
                <div className="flex flex-col gap-1 text-end">
                  <dt className="text-sm font-semibold text-muted-foreground">Criada em</dt>
                  <dd>
                    <AccountDate date={account.createdAt} />
                  </dd>
                </div>
              </dl>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
