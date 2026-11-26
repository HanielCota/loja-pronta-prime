import type { Metadata } from 'next';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { adminCard } from '@/features/admin/components/admin-card';
import { statusBadge } from '@/features/member/components/area-shell';
import { patchNotes } from '@/features/patch-notes/entries';
import { searchPatchNotes } from '@/features/patch-notes/search';
import { getParam, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Novidades' };

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'long',
  timeZone: 'America/Sao_Paulo',
});
const numberFormat = new Intl.NumberFormat('pt-BR');
const SEARCH_LIMIT = 160;
const updatesCard = cn(adminCard, 'gap-4');

export default async function UpdatesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/novidades');
  const { q } = await searchParams;
  const query = getParam(q)?.trim().slice(0, SEARCH_LIMIT) ?? '';
  const days = searchPatchNotes(patchNotes, query);
  const matches = days.reduce((count, day) => count + day.changes.length, 0);

  return (
    <AdminPage
      title="Novidades"
      intro="Histórico de mudanças na plataforma. As datas seguem o horário de Brasília."
    >
      <search aria-label="Histórico de novidades" className={updatesCard}>
        <form
          action="/admin/novidades"
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          method="get"
        >
          <FloatingLabelInput
            autoComplete="off"
            defaultValue={query}
            id="updates-search"
            key={query}
            label="Buscar no histórico"
            maxLength={SEARCH_LIMIT}
            name="q"
            type="search"
          />
          <Button className="sm:w-auto" type="submit">
            <Search aria-hidden="true" />
            Buscar
          </Button>
        </form>
        {query ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <p className="text-body text-muted-foreground">
              {matches === 0
                ? 'Nenhuma mudança encontrada.'
                : matches === 1
                  ? '1 mudança encontrada'
                  : `${numberFormat.format(matches)} mudanças encontradas`}
            </p>
            <Button asChild className="ms-auto" size="inline" variant="link">
              <Link href="/admin/novidades">Limpar busca</Link>
            </Button>
          </div>
        ) : null}
      </search>
      {days.length > 0 ? (
        <ol aria-label="Histórico de alterações" className="flex flex-col gap-6">
          {days.map((day) => (
            <li key={day.date}>
              <section
                className={cn(updatesCard, '@container')}
                aria-labelledby={`updates-${day.date}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2
                    id={`updates-${day.date}`}
                    className="text-headline font-semibold text-balance"
                  >
                    <time dateTime={day.date}>
                      {dateFormat.format(new Date(`${day.date}T12:00:00-03:00`))}
                    </time>
                  </h2>
                  <p className="ms-auto text-sm text-muted-foreground tabular-nums">
                    {day.changes.length === 1
                      ? '1 mudança'
                      : `${numberFormat.format(day.changes.length)} mudanças`}
                  </p>
                </div>
                <ul className="divide-y divide-border border-t border-border">
                  {day.changes.map((change) => (
                    <li
                      className="grid items-start gap-x-6 gap-y-2 py-4 last:pb-0 @min-[36rem]:grid-cols-[minmax(0,1fr)_auto]"
                      key={change.title}
                    >
                      <h3 className="text-body font-semibold text-pretty wrap-anywhere">
                        {change.title}
                      </h3>
                      <span className={cn(statusBadge, '@min-[36rem]:justify-self-end')}>
                        {change.kind}
                      </span>
                      <p className="max-w-prose text-body text-pretty wrap-anywhere text-muted-foreground @min-[36rem]:col-start-1">
                        {change.description}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            </li>
          ))}
        </ol>
      ) : null}
    </AdminPage>
  );
}
