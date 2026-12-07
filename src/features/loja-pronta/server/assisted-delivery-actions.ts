'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireProductAction } from '@/features/products/server/access';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { requireAdmin } from '@/features/admin/server/access';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempt } from '@/server/auth/rate-limit';
import {
  INITIAL_DELIVERY_SIZE,
  parseMemberAccess,
  shopeeDeliveryShopId,
  type DeliveryAccessState,
} from '../assisted-delivery';
import { ASSISTED_DELIVERY_PATH, DELIVERY_QUEUE_PATH } from '../delivery-paths';
import {
  cancelAssistedDelivery,
  claimAssistedDelivery,
  confirmAssistedItems,
  releaseAssistedDelivery,
  requestAssistedDelivery,
  revealDeliveryAccess,
} from './assisted-delivery';

export async function submitAssistedDelivery(form: FormData) {
  return runAsStudent('submitAssistedDelivery', async () => {
    const { userId } = await requireProductAction('loja-pronta');
    const shopId = shopeeDeliveryShopId(String(form.get('shopUrl') ?? '').trim());
    const approval = String(form.get('approval') ?? '');
    if (!shopId || !/^[a-f0-9]{64}$/.test(approval)) {
      redirect(`${ASSISTED_DELIVERY_PATH}?resultado=invalid`);
    }

    // The first request requires member credentials. A review of remaining products reuses them.
    const needsAccess = form.has('memberLogin');
    const access = parseMemberAccess(form.get('memberLogin'), form.get('memberPassword'));
    if (needsAccess && !access) {
      redirect(`${ASSISTED_DELIVERY_PATH}?resultado=access`);
    }

    const saved = await requestAssistedDelivery(
      userId,
      shopId,
      approval,
      access ?? undefined,
    ).catch((error: unknown) => {
      console.error('[assisted-delivery] Request failed.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      return false;
    });
    revalidatePath(DELIVERY_QUEUE_PATH);
    redirect(`${ASSISTED_DELIVERY_PATH}?resultado=${saved ? 'sent' : 'unavailable'}`);
  });
}

export async function startAssistedDelivery(form: FormData) {
  const { user, session } = await requireStaff(DELIVERY_QUEUE_PATH, 'stores.deliver');
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success || session.impersonatedBy) {
    redirect(DELIVERY_QUEUE_PATH);
  }

  const saved =
    form.get('access') === 'confirmed' &&
    (await claimAssistedDelivery(id.data, { userId: user.id, sessionId: session.id }).catch(
      (error: unknown) => {
        console.error('[assisted-delivery] Claim failed.', {
          deliveryId: id.data,
          errorKind: error instanceof Error ? error.name : typeof error,
        });
        return false;
      },
    ));
  revalidatePath(DELIVERY_QUEUE_PATH);
  redirect(`${DELIVERY_QUEUE_PATH}/${id.data}?resultado=${saved ? 'started' : 'unavailable'}`);
}

export async function cancelOwnAssistedDelivery(form: FormData) {
  return runAsStudent('cancelOwnAssistedDelivery', async () => {
    const { userId } = await requireProductAction('loja-pronta');
    const id = z.uuid().safeParse(form.get('deliveryId'));
    if (!id.success) {
      redirect(`${ASSISTED_DELIVERY_PATH}?resultado=cancel-changed`);
    }

    const result = await cancelAssistedDelivery(userId, id.data);
    revalidatePath(DELIVERY_QUEUE_PATH);
    redirect(`${ASSISTED_DELIVERY_PATH}?resultado=cancel-${result}`);
  });
}

export async function saveAssistedDeliveryItems(form: FormData) {
  const { user, session } = await requireStaff(DELIVERY_QUEUE_PATH, 'stores.deliver');
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success || session.impersonatedBy) redirect(DELIVERY_QUEUE_PATH);
  const items = Array.from(
    { length: INITIAL_DELIVERY_SIZE },
    (_, index) => String(form.get(`item-${index}`) ?? '').trim() || null,
  );
  if (items.some((item) => item !== null && !/^[1-9]\d{0,15}$/.test(item)))
    redirect(`${DELIVERY_QUEUE_PATH}/${id.data}?resultado=invalid`);
  const saved = await confirmAssistedItems(
    id.data,
    { userId: user.id, sessionId: session.id },
    String(form.get('reconciliation') ?? ''),
    items,
    form.get('brand') === 'confirmed',
  );
  revalidatePath(DELIVERY_QUEUE_PATH);
  revalidatePath('/loja-pronta');
  redirect(`${DELIVERY_QUEUE_PATH}/${id.data}?resultado=${saved ? 'saved' : 'invalid'}`);
}

export async function recoverAssistedDelivery(form: FormData) {
  const { user, session } = await requireAdmin(DELIVERY_QUEUE_PATH);
  const id = z.uuid().safeParse(form.get('id'));
  const expected = String(form.get('reconciliation') ?? '');
  const mode = form.get('mode');
  if (!id.success || (mode !== 'release' && mode !== 'review')) redirect(DELIVERY_QUEUE_PATH);
  const saved =
    form.get('reconciled') === 'yes' &&
    (await releaseAssistedDelivery(
      id.data,
      { userId: user.id, sessionId: session.id },
      expected,
      mode === 'review',
    ));
  revalidatePath(DELIVERY_QUEUE_PATH);
  revalidatePath(ASSISTED_DELIVERY_PATH);
  redirect(
    `${DELIVERY_QUEUE_PATH}/${id.data}?resultado=${saved ? 'recovered' : 'recovery-unavailable'}`,
  );
}

export async function showAssistedDeliveryAccess(
  _state: DeliveryAccessState,
  form: FormData,
): Promise<DeliveryAccessState> {
  const { user, session } = await requireStaff(DELIVERY_QUEUE_PATH, 'stores.deliver');
  const id = z.uuid().safeParse(form.get('id'));
  const expected = form.get('reconciliation');
  if (!id.success || typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) {
    return { error: 'Abra a entrega novamente para consultar o acesso.' };
  }

  if (!(await consumeAttempt('deliveryAccessPerUser', user.id))) {
    return { error: 'Espere um minuto e tente de novo.' };
  }

  const access = await revealDeliveryAccess(
    id.data,
    { userId: user.id, sessionId: session.id },
    expected,
  ).catch((error: unknown) => {
    console.error('[assisted-delivery] Could not show member access.', {
      deliveryId: id.data,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return null;
  });
  return (
    access ?? { error: 'O acesso não está disponível. Abra a entrega novamente para conferir.' }
  );
}
