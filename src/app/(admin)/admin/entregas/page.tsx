import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { DELIVERY_QUEUE_PATH } from '@/features/loja-pronta/delivery-paths';
import {
  listAssistedDeliveries,
  newAssistedDeliveryPilot,
} from '@/features/loja-pronta/server/assisted-delivery';
import { adminCard } from '@/features/admin/components/admin-card';
import { requireStaff } from '@/features/staff/server/staff-guard';

export const metadata: Metadata = { title: 'Entregas de lojas' };

export default async function DeliveryQueuePage() {
  const { user } = await requireStaff(DELIVERY_QUEUE_PATH, 'stores.deliver');
  const deliveries = await listAssistedDeliveries();

  return (
    <AdminPage
      title="Entregas de lojas"
      intro="Assuma uma entrega para conferir o acesso, aplicar a marca e publicar os anúncios na Shopee."
    >
      {!newAssistedDeliveryPilot() ? (
        <p className={`${adminCard} text-body text-muted-foreground`}>
          Novas solicitações em breve. A abertura depende da configuração do modelo de importação,
          do fornecedor e da conta escolhida para o teste.
        </p>
      ) : null}
      {!deliveries.length ? (
        <p className={`${adminCard} text-body text-muted-foreground`}>
          Nenhuma entrega solicitada.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {deliveries.map((delivery) => (
            <li key={delivery.id} className={`${adminCard} gap-3`}>
              <h2 className="text-title font-semibold wrap-anywhere">{delivery.brandName}</h2>
              <p className="text-body text-muted-foreground">
                {delivery.completedAt
                  ? 'Entregue'
                  : delivery.operatorId === user.id
                    ? 'Em andamento com você'
                    : delivery.operatorId
                      ? 'Em andamento com outro atendente'
                      : 'Aguardando atendente'}
              </p>
              <Button asChild variant="soft" className="mt-auto">
                <Link href={`${DELIVERY_QUEUE_PATH}/${delivery.id}`}>Ver entrega</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
