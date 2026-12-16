import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { adminCard } from '@/features/admin/components/admin-card';
import { ADMIN_STORE_STATUS_LABELS } from '@/features/automatic-store/store-approval';
import { STORE_SETUPS_PATH } from '@/features/automatic-store/store-approval-paths';
import { listStoreSetups } from '@/features/automatic-store/server/approval';
import { saveStoreAutopilotAction } from '@/features/automatic-store/server/approval-actions';
import { readStoreAutopilot } from '@/features/automatic-store/server/autopilot';
import { automaticStoreEnabled } from '@/features/automatic-store/server/flow';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { hasAdminRole } from '@/lib/account-roles';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Lojas automáticas' };

const results: Record<string, string> = {
  'piloto-ligado': 'Piloto automático ligado. As lojas que esperavam aprovação vão ser publicadas.',
  'piloto-desligado': 'Piloto automático desligado. As próximas lojas esperam sua aprovação.',
};

export default async function StoreSetupsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const [stores, autopilot] = await Promise.all([listStoreSetups(), readStoreAutopilot()]);
  const waiting = stores.filter((store) => store.status === 'awaiting_approval').length;
  const result = results[getParam((await searchParams).resultado) ?? ''];

  return (
    <AdminPage
      title="Lojas automáticas"
      intro="A plataforma monta a loja de cada cliente. Confira e aprove antes de ir para a Shopee."
    >
      {result ? <output className="block text-body">{result}</output> : null}
      {!automaticStoreEnabled() ? (
        <p className={`${adminCard} text-body text-muted-foreground`}>
          A montagem automática está em breve. A conexão com o SellBridge ainda precisa ser
          configurada.
        </p>
      ) : null}
      <section className={`${adminCard} gap-3`} aria-labelledby="autopilot-title">
        <h2 id="autopilot-title" className="text-title font-semibold">
          Piloto automático {autopilot ? 'ligado' : 'desligado'}
        </h2>
        <p className="text-body text-muted-foreground">
          {autopilot
            ? 'Cada loja vai para a Shopee assim que a cliente liga a conta, sem esperar aprovação.'
            : waiting === 1
              ? '1 loja está esperando sua aprovação.'
              : `${waiting} lojas estão esperando sua aprovação.`}
        </p>
        {hasAdminRole(user.role) ? (
          <form action={saveStoreAutopilotAction}>
            {autopilot ? null : <input type="hidden" name="autopilot" value="on" />}
            {/* Secundário: a ação principal da tela é conferir as lojas que esperam. */}
            <Button variant="soft">
              {autopilot ? 'Desligar piloto automático' : 'Ligar piloto automático'}
            </Button>
          </form>
        ) : (
          <p className="text-body text-muted-foreground">
            Só um administrador liga ou desliga o piloto automático.
          </p>
        )}
      </section>
      {!stores.length ? (
        <p className={`${adminCard} text-body text-muted-foreground`}>
          Nenhuma loja automática ainda.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {stores.map((store) => (
            <li key={store.userId} className={`${adminCard} gap-3`}>
              <h2 className="text-title font-semibold wrap-anywhere">
                {store.storeName ?? store.name}
              </h2>
              <p className="text-body wrap-anywhere text-muted-foreground">
                {store.name} · {store.email}
              </p>
              <p className="text-body font-semibold">{ADMIN_STORE_STATUS_LABELS[store.status]}</p>
              <Button
                asChild
                variant={store.status === 'awaiting_approval' ? 'default' : 'soft'}
                className="mt-auto"
              >
                <Link href={`${STORE_SETUPS_PATH}/${encodeURIComponent(store.userId)}`}>
                  {store.status === 'awaiting_approval' ? 'Conferir e aprovar' : 'Ver loja'}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
