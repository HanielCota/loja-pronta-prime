import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AUTOMATIC_STORE_PATH } from '@/features/automatic-store/journey';
import { readJourney } from '@/features/automatic-store/server/flow';
import { readProductAccess } from '@/features/products/server/access';

/**
 * Com o caminho automático ligado, a Loja Pronta é só `/minha-loja`: a plataforma escolhe o
 * fornecedor e os produtos. Os endereços antigos (conversa, fornecedores, produtos, Shopee) levavam
 * para a escolha manual, então todos voltam para a loja automática. Sem acesso, a guarda da página
 * decide (login ou início).
 */
export default async function LojaProntaLayout({ children }: { children: ReactNode }) {
  const access = await readProductAccess('loja-pronta');
  if (access) {
    const journey = await readJourney(access.session.user.id);
    if (journey !== null && journey.account !== null) {
      redirect(AUTOMATIC_STORE_PATH);
    }
  }

  return children;
}
