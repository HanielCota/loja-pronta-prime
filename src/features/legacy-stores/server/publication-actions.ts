'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/server/db';
import { requireProductAction } from '@/features/products/server/access';
import { assertAssistantAccess } from '@/features/assistant/server/metrics';
import { shopeeApplicationId } from '@/features/shopee/authorization';
import { ShopeeApiError } from '@/features/shopee/server/client';
import { getActiveShopeeConnection, readShopeeAccess } from '@/features/shopee/server/connection';
import { importedProduct, reportCatalogWriteFailure } from './catalog-data';
import { loadRecoveredPublicationOptions } from './publication-options';
import {
  recoveredPublication,
  saveRecoveredPublicationOptions,
  reviewRecoveredPublication,
  confirmRecoveredPublication,
} from './publication-data';
import { recoveredPublicationEnabled } from './publication-runtime';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { publicationLocked, recoveredConfirmationSchema } from '../publication';
import { catalogRevisionSchema } from '../catalog-import';

const root = '/loja-pronta/produtos/recovered';
const pathFor = (id: string) => `${root}/${id}/publish`;
const productIdSchema = z.guid();
const METADATA_TIMEOUT_MS = 25_000;

async function publicationConfig(userId: string) {
  if (!recoveredPublicationEnabled()) {
    throw new Error('Recovered publication is disabled.');
  }

  const config = await assertAssistantAccess(userId, 'loja-pronta');
  if (config.SHOPEE_ENVIRONMENT !== 'live') {
    throw new Error('Recovered publication requires a live connection.');
  }

  return config;
}

export async function startRecoveredPublication(form: FormData): Promise<void> {
  return runAsStudent('startRecoveredPublication', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const parsed = productIdSchema.safeParse(form.get('productId'));
    if (!parsed.success) {
      redirect(root);
    }

    const id = parsed.data;
    const startedAt = Date.now();
    let result = 'unavailable';
    let stage = 'catalog';
    let deadline: AbortSignal | undefined;
    try {
      const imported = await importedProduct(db.$client, userId, id);
      if (!imported) {
        throw new Error('scope');
      }

      const existing = await recoveredPublication(db.$client, userId, id);
      if (existing && publicationLocked(existing.status)) {
        result = 'ready';
      } else if (!(await consumeAttempt('shopeePerUser', userId))) {
        result = 'limited';
      } else {
        stage = 'connection';
        const config = await publicationConfig(userId);
        const access = await readShopeeAccess(userId, config);

        stage = 'metadata';
        deadline = AbortSignal.timeout(METADATA_TIMEOUT_MS);
        const categoryId = Number(form.get('categoryId') || imported.product.categoryId);
        const context = await loadRecoveredPublicationOptions(config, access, categoryId, deadline);

        stage = 'save';
        const saved = await saveRecoveredPublicationOptions(
          db.$client,
          userId,
          id,
          shopeeApplicationId(config),
          access.shopId,
          context,
          {
            sessionId: session.session.id,
            authorizationId: access.authorizationId,
            allowStaffVisit: false,
          },
        );
        result = saved ? 'ready' : 'unavailable';
      }
    } catch (error) {
      const timedOut = stage === 'metadata' && deadline?.aborted;
      const reason = timedOut
        ? 'timeout'
        : error instanceof ShopeeApiError
          ? error.reason
          : 'unexpected';
      console.warn('[shopee] Recovered publication preparation failed.', {
        stage,
        reason,
        elapsedMs: Date.now() - startedAt,
      });
      result = timedOut ? 'timeout' : 'unavailable';
    }

    revalidatePath(pathFor(id));
    redirect(`${pathFor(id)}?resultado=${result}`);
  });
}

export async function reviewRecoveredPublicationAction(form: FormData): Promise<void> {
  return runAsStudent('reviewRecoveredPublicationAction', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const product = productIdSchema.safeParse(form.get('productId'));
    if (!product.success) {
      redirect(root);
    }

    const id = product.data;
    const revision = catalogRevisionSchema.safeParse(form.get('revision'));
    const publicationId = productIdSchema.safeParse(form.get('publicationId'));
    if (!revision.success || !publicationId.success) {
      redirect(`${pathFor(id)}?resultado=invalid`);
    }

    let result = 'invalid';
    try {
      const config = await publicationConfig(userId);
      const connection = await getActiveShopeeConnection(userId, config);
      if (connection) {
        const saved = await reviewRecoveredPublication(
          db.$client,
          userId,
          id,
          revision.data,
          publicationId.data,
          { applicationId: shopeeApplicationId(config), ...connection },
          form,
          undefined,
          { sessionId: session.session.id },
        );
        result = saved ? 'reviewed' : 'invalid';
      }
    } catch (error) {
      reportCatalogWriteFailure('publication-review', error);
    }

    revalidatePath(pathFor(id));
    redirect(`${pathFor(id)}?resultado=${result}`);
  });
}

export async function confirmRecoveredPublicationAction(form: FormData): Promise<void> {
  return runAsStudent('confirmRecoveredPublicationAction', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const product = productIdSchema.safeParse(form.get('productId'));
    if (!product.success) {
      redirect(root);
    }

    const id = product.data;
    const confirmation = recoveredConfirmationSchema.safeParse({
      productId: id,
      fingerprint: form.get('fingerprint'),
      confirmation: form.get('confirmation'),
    });
    if (!confirmation.success) {
      redirect(`${pathFor(id)}?resultado=expired`);
    }

    let saved = false;
    try {
      const config = await publicationConfig(userId);
      const connection = await getActiveShopeeConnection(userId, config);
      if (connection) {
        saved = Boolean(
          await confirmRecoveredPublication(
            db.$client,
            userId,
            id,
            confirmation.data.fingerprint,
            { applicationId: shopeeApplicationId(config), ...connection },
            undefined,
            { sessionId: session.session.id },
          ),
        );
      }
    } catch (error) {
      reportCatalogWriteFailure('publication-confirmation', error);
    }

    revalidatePath(pathFor(id));
    redirect(`${pathFor(id)}?resultado=${saved ? 'confirmed' : 'expired'}`);
  });
}
