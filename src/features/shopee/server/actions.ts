'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { env } from '@/config/env';
import { SHOPEE_CONNECT_PATH } from '@/config/shopee';
import { shopeeEntry, shopeeConnectionPath, shopeeEntryProduct } from '../entry';
import { getStorePhase } from '@/features/loja-pronta/server/store';
import { requireProductAction } from '@/features/products/server/access';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { getShopeeConfiguration, reportShopeeFailure } from './client';
import { canUseShopee, parseManualShopeeCallback } from '../authorization';
import {
  beginShopeeAuthorization,
  advanceToShopeeConnection,
  advanceWithShopeeConnection,
  finishShopeeAuthorization,
  removeShopeeConnection,
} from './connection';

// As ações de conexão aceitam os dois cursos do SLL (expert nulo): quem comprou pelo Zé conecta a
// loja pela mesma tela, aberta no menu do curso dele.

/**
 * "A Shopee liberou a minha conta": a loja passa pra conexão (fase 4). Só quem está na fase da
 * conta avança (outra aba, ou a action chamada direto, não pula nem volta fase).
 */
export async function confirmShopeeAccount(): Promise<void> {
  return runAsStudent('confirmShopeeAccount', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    if (!(await advanceToShopeeConnection({ userId, sessionId: session.session.id }))) {
      redirect('/loja-pronta');
    }

    redirect(SHOPEE_CONNECT_PATH);
  });
}

export async function connectShopee(formData: FormData): Promise<void> {
  return runAsStudent('connectShopee', async () => {
    const origin = shopeeEntry(formData.get('origin'));
    const { userId, session } = await requireProductAction(shopeeEntryProduct(origin), null);
    if (origin === 'loja-pronta' && (await getStorePhase(userId)) < 4) redirect('/loja-pronta');
    const config = getShopeeConfiguration();
    if (
      !config ||
      !canUseShopee(config, userId, session.user.role) ||
      config.SHOPEE_CALLBACK_MODE !== 'automatic'
    )
      redirect(`${shopeeConnectionPath(origin)}?resultado=unavailable`);
    if (!(await consumeAttempt('shopeePerUser', userId)))
      redirect(`${shopeeConnectionPath(origin)}?resultado=limited`);
    let url: string | null;
    try {
      url = await beginShopeeAuthorization(
        userId,
        session.session.id,
        config,
        env.BETTER_AUTH_URL,
        origin,
      );
    } catch (error) {
      reportShopeeFailure('start', error);
      redirect(`${shopeeConnectionPath(origin)}?resultado=failed`);
    }

    if (!url) {
      redirect(`${shopeeConnectionPath(origin)}?resultado=expired`);
    }

    redirect(url);
  });
}

export type ManualShopeeStartResult = { authorizationUrl?: string; error?: string } | undefined;
export type ManualShopeeResult = { error: string } | undefined;

export async function startManualShopeeAuthorization(
  _state: ManualShopeeStartResult,
  formData: FormData,
): Promise<ManualShopeeStartResult> {
  return runAsStudent('startManualShopeeAuthorization', async () => {
    const origin = shopeeEntry(formData.get('origin'));
    const { userId, session } = await requireProductAction(shopeeEntryProduct(origin), null);
    if (origin === 'loja-pronta' && (await getStorePhase(userId)) < 4) redirect('/loja-pronta');
    const config = getShopeeConfiguration();
    if (
      !config ||
      !canUseShopee(config, userId, session.user.role) ||
      config.SHOPEE_CALLBACK_MODE !== 'manual'
    )
      redirect(`${shopeeConnectionPath(origin)}?resultado=unavailable`);
    if (!(await consumeAttempt('shopeePerUser', userId)))
      return { error: 'Aguarde um minuto antes de tentar novamente.' };
    try {
      const authorizationUrl = await beginShopeeAuthorization(
        userId,
        session.session.id,
        config,
        env.BETTER_AUTH_URL,
        origin,
      );
      if (!authorizationUrl) {
        return { error: 'Sua autorização venceu. Entre novamente para conectar a loja.' };
      }

      return { authorizationUrl };
    } catch (error) {
      reportShopeeFailure('start', error);
      return { error: 'Não foi possível preparar a conexão. Tente de novo.' };
    }
  });
}

export async function completeManualShopeeAuthorization(
  _state: ManualShopeeResult,
  formData: FormData,
): Promise<ManualShopeeResult> {
  return runAsStudent('completeManualShopeeAuthorization', async () => {
    const origin = shopeeEntry(formData.get('origin'));
    const { userId, session } = await requireProductAction(shopeeEntryProduct(origin), null);
    if (origin === 'loja-pronta' && (await getStorePhase(userId)) < 4) redirect('/loja-pronta');
    const config = getShopeeConfiguration();
    if (
      !config ||
      !canUseShopee(config, userId, session.user.role) ||
      config.SHOPEE_CALLBACK_MODE !== 'manual'
    )
      redirect(`${shopeeConnectionPath(origin)}?resultado=unavailable`);
    if (!(await consumeAttempt('shopeeManualReturnPerUser', userId)))
      return { error: 'Aguarde um minuto antes de tentar novamente.' };
    const returnUrl = formData.get('returnUrl');
    const callback =
      typeof returnUrl === 'string' ? parseManualShopeeCallback(returnUrl, config) : null;
    if (!callback) {
      return { error: 'Copie o endereço completo que apareceu depois de autorizar na Shopee.' };
    }

    let result = 'failed';
    try {
      result = await finishShopeeAuthorization(
        { ...callback, userId, sessionId: session.session.id },
        config,
      );
    } catch (error) {
      reportShopeeFailure('callback', error);
    }
    redirect(`${shopeeConnectionPath(origin)}?resultado=${result}`);
  });
}

export async function disconnectShopee(formData: FormData): Promise<void> {
  return runAsStudent('disconnectShopee', async () => {
    const origin = shopeeEntry(formData.get('origin'));
    const product = shopeeEntryProduct(origin);
    const { userId, session } = await requireProductAction(product, null);
    const config = getShopeeConfiguration();
    const path = shopeeConnectionPath(origin);
    if (!config) {
      redirect(`${path}?resultado=unavailable`);
    }

    const authorizationId = z.uuid().safeParse(formData.get('authorizationId'));
    if (!authorizationId.success) {
      redirect(`${path}?resultado=connection-changed`);
    }

    // A conta e a sessão são conferidas de novo na transação que apaga a conexão.
    const removed = await removeShopeeConnection(userId, config, {
      authorizationId: authorizationId.data,
      initiatingSession: { sessionId: session.session.id, product },
    });
    redirect(`${path}?resultado=${removed ? 'disconnected' : 'connection-changed'}`);
  });
}

/** Uma conexão feita pelo SLL pode ser reutilizada, após conferir a loja e o acesso atual. */
export async function continueWithConnectedShopee(): Promise<void> {
  return runAsStudent('continueWithConnectedShopee', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const config = getShopeeConfiguration();
    if (
      !config ||
      !canUseShopee(config, userId, session.user.role) ||
      config.SHOPEE_ENVIRONMENT !== 'live'
    ) {
      redirect(`${SHOPEE_CONNECT_PATH}?resultado=unavailable`);
    }

    let advanced: boolean;
    try {
      advanced = await advanceWithShopeeConnection(
        { userId, sessionId: session.session.id },
        config,
      );
    } catch {
      redirect(`${SHOPEE_CONNECT_PATH}?resultado=failed`);
    }

    if (!advanced) {
      redirect(`${SHOPEE_CONNECT_PATH}?resultado=failed`);
    }

    redirect('/loja-pronta/produtos');
  });
}
