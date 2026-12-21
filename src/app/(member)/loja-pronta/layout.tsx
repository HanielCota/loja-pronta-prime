import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AUTOMATIC_STORE_PATH } from '@/features/automatic-store/journey';
import { readJourney } from '@/features/automatic-store/server/flow';
import { isStaffVisit } from '@/features/automatic-store/server/progress';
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
    // Na visita da equipe só lê: pôr a conta na fila contaria como se a aluna tivesse entrado.
    const journey = await readJourney(access.session.user.id, { readOnly: await isStaffVisit() });
    if (journey !== null && journey.account !== null) {
      redirect(AUTOMATIC_STORE_PATH);
    }
  }

  return children;
}
