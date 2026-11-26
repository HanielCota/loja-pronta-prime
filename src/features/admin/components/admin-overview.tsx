import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  CircleAlert,
  KeyRound,
  Radio,
  ReceiptText,
  ShieldBan,
  Store,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { cn } from '@/lib/utils';
import { productLabel } from '../account-labels';
import type { ProductId } from '@/config/products';
import { formatLastSeen } from '@/features/presence/presence';
import { AreaTag, type PresenceRow } from './presence-table';

/** O que a visão geral mostra (lido em `server/overview.ts`). */
export type AdminOverviewData = {
  totals: {
    accounts: number;
    newThisWeek: number;
    blocked: number;
    sll: number;
    lojaPronta: number;
    activePurchases: number;
    pendingHotmart: number;
  };
  recentAccounts: { id: string; name: string; email: string; createdAt: Date }[];
  recentAccess: {
    id: string;
    name: string;
    product: ProductId;
    action: 'granted' | 'revoked';
    createdAt: Date;
  }[];
  recentHotmart: { id: string; event: string; buyerEmail: string; receivedAt: Date }[];
};

// Dia, mês e hora: nas listas curtas, o ano ocuparia o espaço do nome e do email.
// Fuso fixo: o mesmo texto no servidor (UTC) e no navegador, sempre na hora do Brasil.
const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const numberFormat = new Intl.NumberFormat('pt-BR');

const overviewCard = cn(adminCard, 'gap-4');
const cardHeader =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 @min-[25rem]:grid-cols-[minmax(0,1fr)_auto_auto]';
const cardHeaderIcon =
  'col-start-2 row-start-1 grid size-10 place-items-center rounded-full @min-[25rem]:col-start-3';
const cardHeaderAction =
  'col-span-2 max-w-full justify-self-end @min-[25rem]:col-span-1 @min-[25rem]:col-start-2 @min-[25rem]:row-start-1';
const rowLink =
  '-mx-2 flex min-h-11 rounded-2xl px-2 py-3 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-150';

/** Each metric links to the related management page. */
function StatTile({
  href,
  label,
  value,
  Icon,
}: {
  href: string;
  label: string;
  value: number;
  Icon: LucideIcon;
}) {
  return (
    <Link
      className="flex h-full min-w-0 flex-col gap-2 rounded-2xl bg-muted p-3 outline-none hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-[background-color,transform] motion-safe:duration-150 motion-safe:ease-fluid motion-safe:active:scale-[0.98] sm:p-4 forced-colors:border forced-colors:border-[LinkText]"
      href={href}
    >
      <span className="grid size-9 place-items-center rounded-full bg-primary-soft text-link">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="text-title-lg font-semibold wrap-anywhere text-foreground tabular-nums">
        {numberFormat.format(value)}
      </span>
      <span className="text-sm font-semibold wrap-anywhere text-link">{label}</span>
    </Link>
  );
}

/** A short list with a link to its full page. */
function RecentPanel({
  id,
  title,
  href,
  linkLabel,
  Icon,
  empty,
  children,
}: {
  id: string;
  title: string;
  href: string;
  linkLabel: string;
  Icon: LucideIcon;
  empty: string | null;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={cn(overviewCard, '@container')}>
      <div className={cardHeader}>
        <h2 className="text-headline font-semibold text-balance wrap-anywhere" id={id}>
          {title}
        </h2>
        <span className={cn(cardHeaderIcon, 'bg-primary-soft text-link')}>
          <Icon aria-hidden="true" className="size-5" />
        </span>
        <Button
          asChild
          className={cn(cardHeaderAction, 'text-end text-sm wrap-anywhere whitespace-normal')}
          size="inline"
          variant="link"
        >
          <Link href={href}>{linkLabel}</Link>
        </Button>
      </div>
      {empty ? <p className="text-body text-muted-foreground">{empty}</p> : children}
    </section>
  );
}

function RecentItemDetails({ title, detail, date }: { title: string; detail: string; date: Date }) {
  return (
    <span className="flex w-full min-w-0 flex-col gap-x-4 gap-y-1 @min-[25rem]:flex-row @min-[25rem]:items-baseline @min-[25rem]:justify-between">
      <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
        <span className="text-body font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground">{detail}</span>
      </span>
      <time
        className="text-sm whitespace-nowrap text-muted-foreground tabular-nums"
        dateTime={date.toISOString()}
      >
        {dateFormat.format(date)}
      </time>
    </span>
  );
}

const hotmartEventLabels: Record<string, string> = {
  PURCHASE_APPROVED: 'Compra aprovada',
  PURCHASE_COMPLETE: 'Compra concluída',
  PURCHASE_REFUNDED: 'Reembolso',
  PURCHASE_CHARGEBACK: 'Contestação',
  PURCHASE_CANCELED: 'Cancelamento',
};

export function AdminOverview({
  overview,
  online,
  onlineTotal,
  now,
}: {
  overview: AdminOverviewData;
  /** Quem está online agora (a lista completa fica em /admin/online). */
  online: PresenceRow[];
  /** Quantas pessoas estão online de verdade (a lista tem teto). */
  onlineTotal: number;
  now: Date;
}) {
  const { totals, recentAccounts, recentAccess, recentHotmart } = overview;

  return (
    <div className="@container flex min-w-0 flex-col gap-6">
      {totals.pendingHotmart > 0 ? (
        <section aria-labelledby="hotmart-alert" className={cn(overviewCard, '@container gap-3')}>
          <div className={cn(cardHeader, 'gap-y-2')}>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-headline font-semibold" id="hotmart-alert">
                Pendências da Hotmart
              </h2>
              <p className="text-sm text-muted-foreground">
                {totals.pendingHotmart === 1
                  ? '1 aviso precisa de correção.'
                  : `${numberFormat.format(totals.pendingHotmart)} avisos precisam de correção.`}
              </p>
            </div>
            <span className={cn(cardHeaderIcon, 'bg-destructive-soft text-destructive')}>
              <CircleAlert aria-hidden="true" className="size-5" />
            </span>
            <Button asChild className={cn(cardHeaderAction, 'w-fit px-4 text-sm')} variant="soft">
              <Link href="/admin/hotmart#hotmart-pending">Ver pendências de acesso</Link>
            </Button>
          </div>
        </section>
      ) : null}
      <section aria-labelledby="overview-metrics" className={overviewCard}>
        <h2 className="text-headline font-semibold" id="overview-metrics">
          Números do painel
        </h2>
        <ul className="grid auto-rows-fr grid-cols-2 gap-3 @min-[36rem]:grid-cols-3 @min-[60rem]:grid-cols-6">
          <li>
            <StatTile
              href="/admin/contas"
              Icon={UsersRound}
              label="Contas"
              value={totals.accounts}
            />
          </li>
          <li>
            <StatTile
              href="/admin/contas"
              Icon={UserPlus}
              label="Novas em 7 dias"
              value={totals.newThisWeek}
            />
          </li>
          <li>
            <StatTile href="/admin/acessos" Icon={BookOpen} label="Com SLL" value={totals.sll} />
          </li>
          <li>
            <StatTile
              href="/admin/acessos"
              Icon={Store}
              label="Com Loja Pronta"
              value={totals.lojaPronta}
            />
          </li>
          <li>
            <StatTile
              href="/admin/hotmart"
              Icon={ReceiptText}
              label="Compras ativas"
              value={totals.activePurchases}
            />
          </li>
          <li>
            <StatTile
              href="/admin/contas"
              Icon={ShieldBan}
              label="Contas bloqueadas"
              value={totals.blocked}
            />
          </li>
        </ul>
      </section>

      <div className="grid gap-6 @min-[48rem]:auto-rows-fr @min-[48rem]:grid-cols-2">
        <RecentPanel
          empty={online.length ? null : 'Ninguém com a plataforma aberta agora.'}
          href="/admin/online"
          Icon={Radio}
          id="online-now"
          linkLabel="Ver quem está online"
          title={`Online agora (${numberFormat.format(onlineTotal)})`}
        >
          <ul className="divide-y divide-border">
            {online.slice(0, 6).map((row) => (
              <li key={row.userId}>
                <Link
                  className={cn(rowLink, 'flex-col gap-2 wrap-anywhere')}
                  href={`/admin/contas/${row.userId}`}
                >
                  <span className="text-body font-semibold">{row.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {[row.page, row.lessonTitle].filter(Boolean).join(' · ')}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <AreaTag area={row.area} />
                    <span className="text-sm text-muted-foreground">
                      {[row.device?.kindLabel, formatLastSeen(row.lastSeenAt, now)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </RecentPanel>

        <RecentPanel
          empty={recentAccounts.length ? null : 'Nenhuma conta ainda.'}
          href="/admin/contas"
          Icon={UsersRound}
          id="recent-accounts"
          linkLabel="Ver contas"
          title="Contas novas"
        >
          <ul className="divide-y divide-border">
            {recentAccounts.map((account) => (
              <li key={account.id}>
                <Link className={rowLink} href={`/admin/contas/${account.id}`}>
                  <RecentItemDetails
                    date={account.createdAt}
                    detail={account.email}
                    title={account.name}
                  />
                </Link>
              </li>
            ))}
          </ul>
        </RecentPanel>

        <RecentPanel
          empty={recentAccess.length ? null : 'Nenhuma alteração registrada ainda.'}
          href="/admin/acessos"
          Icon={KeyRound}
          id="recent-access"
          linkLabel="Ver histórico"
          title="Acessos alterados"
        >
          <ul className="divide-y divide-border">
            {recentAccess.map((event) => (
              <li className="py-3" key={event.id}>
                <RecentItemDetails
                  date={event.createdAt}
                  detail={`${event.action === 'granted' ? 'Acesso liberado' : 'Acesso removido'} · ${productLabel(event.product)}`}
                  title={event.name}
                />
              </li>
            ))}
          </ul>
        </RecentPanel>

        <RecentPanel
          empty={recentHotmart.length ? null : 'Nenhum aviso da Hotmart recebido ainda.'}
          href="/admin/hotmart"
          Icon={ReceiptText}
          id="recent-hotmart"
          linkLabel="Ver compras"
          title="Avisos da Hotmart"
        >
          <ul className="divide-y divide-border">
            {recentHotmart.map((event) => (
              <li className="py-3" key={event.id}>
                <RecentItemDetails
                  date={event.receivedAt}
                  detail={event.buyerEmail}
                  title={hotmartEventLabels[event.event] ?? event.event}
                />
              </li>
            ))}
          </ul>
        </RecentPanel>
      </div>
    </div>
  );
}
