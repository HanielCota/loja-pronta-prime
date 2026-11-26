import type { Metadata } from 'next';
import { Radio } from 'lucide-react';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { AutoRefresh } from '@/features/admin/components/auto-refresh';
import { presenceDeviceIcons } from '@/features/admin/components/device-label';
import { PresenceTable } from '@/features/admin/components/presence-table';
import { requireAdmin } from '@/features/admin/server/access';
import { getOnlineStudents } from '@/features/admin/server/online';
import { cn } from '@/lib/utils';
import { canManagePresenceVisibility } from '@/features/admin/presence-visibility';
import { getHiddenPresenceAccounts } from '@/features/admin/server/presence-visibility';
import { PresenceVisibilityManager } from '@/features/admin/components/presence-visibility-manager';
import { ONLINE_WINDOW_MS } from '@/features/presence/presence';

export const metadata: Metadata = { title: 'Online agora · Administração' };

const REFRESH_MS = 15_000;
const numberFormat = new Intl.NumberFormat('pt-BR');
const devices = [
  { kind: 'mobile', label: 'Celular' },
  { kind: 'tablet', label: 'Tablet' },
  { kind: 'desktop', label: 'Computador' },
  { kind: 'unknown', label: 'Sem informação' },
] as const;

const onlineCard = cn(adminCard, '@container gap-5');

/** Quem está com uma área aberta agora e em que página. */
export default async function AdminOnlinePage({
  searchParams,
}: {
  searchParams: Promise<{ visibility?: string }>;
}) {
  const session = await requireAdmin('/admin/online');
  const owner = canManagePresenceVisibility(session.user);
  const [{ now, rows, total }, hiddenAccounts, params] = await Promise.all([
    getOnlineStudents(),
    owner ? getHiddenPresenceAccounts() : Promise.resolve([]),
    searchParams,
  ]);

  const counts = { mobile: 0, tablet: 0, desktop: 0, unknown: 0 };
  for (const row of rows) {
    counts[row.device?.kind ?? 'unknown'] += 1;
  }

  return (
    <AdminPage
      title="Online agora"
      intro="Veja quem está com a plataforma aberta e o que está acessando."
    >
      <AutoRefresh everyMs={REFRESH_MS} />
      <section aria-labelledby="online-total" className={onlineCard} id="online-summary">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className="text-title font-semibold tabular-nums" id="online-total">
            {total === 1 ? '1 pessoa online' : `${numberFormat.format(total)} pessoas online`}
          </h2>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Radio aria-hidden="true" className="size-5 shrink-0 text-progress-text" />
            Atualiza a cada {REFRESH_MS / 1000} segundos
          </p>
        </div>
        <h3 className="sr-only">Aparelhos na lista</h3>
        <dl className="grid auto-rows-fr grid-cols-2 gap-3 @min-[40rem]:grid-cols-4">
          {devices.map(({ kind, label }) => {
            const Icon = presenceDeviceIcons[kind];

            return (
              <div
                className="flex flex-col gap-2 rounded-2xl bg-muted p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]"
                key={kind}
              >
                <dt className="flex grow flex-col gap-2 text-sm font-semibold wrap-anywhere">
                  <span className="grid size-9 place-items-center rounded-full bg-primary-soft text-link">
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  {label}
                </dt>
                <dd className="text-title-lg font-semibold tabular-nums">
                  {numberFormat.format(counts[kind])}
                </dd>
              </div>
            );
          })}
        </dl>
        {rows.length < total ? (
          <p className="text-sm text-muted-foreground">
            Os aparelhos se referem às {numberFormat.format(rows.length)} pessoas com atividade mais
            recente na lista.
          </p>
        ) : null}
      </section>
      <section aria-labelledby="online-list" className={onlineCard}>
        <div className="flex flex-col gap-2">
          <h2 className="text-headline font-semibold" id="online-list">
            Pessoas na lista
          </h2>
          <p className="text-sm text-muted-foreground">
            A lista considera quem estava com a aba à vista nos últimos {ONLINE_WINDOW_MS / 60_000}{' '}
            minutos.
          </p>
        </div>
        {rows.length ? (
          <PresenceTable now={now} rows={rows} />
        ) : (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
            <p className="text-body text-muted-foreground">
              Ninguém com a plataforma aberta agora.
            </p>
            <Radio aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          </div>
        )}
      </section>
      {owner ? (
        <PresenceVisibilityManager accounts={hiddenAccounts} result={params.visibility} />
      ) : null}
    </AdminPage>
  );
}
