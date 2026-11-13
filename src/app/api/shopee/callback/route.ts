import { NextResponse } from 'next/server';
import { env } from '@/config/env';
import {
  shopeeConnectionPath,
  shopeeEntryProduct,
  type ShopeeEntry,
} from '@/features/shopee/entry';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { getStudentProducts } from '@/features/products/server/access';
import { canUseShopee, parseShopeeCallback } from '@/features/shopee/authorization';
import { getShopeeConfiguration, reportShopeeFailure } from '@/features/shopee/server/client';
import { visitForRoute } from '@/features/staff/server/impersonation';
import { VISIT_BLOCKED_PATH } from '@/features/staff/visit-rules';
import { VISIT_OVER_PATH } from '@/features/staff/visit-window';
import {
  finishShopeeAuthorization,
  getShopeeAuthorizationOrigin,
} from '@/features/shopee/server/connection';

type CallbackOutcome = { result: string; origin: ShopeeEntry };

function redirectCallback(path: string) {
  const response = NextResponse.redirect(new URL(path, env.BETTER_AUTH_URL), 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

async function authorizationResult(
  session: Awaited<ReturnType<typeof getActiveSession>>,
  config: ReturnType<typeof getShopeeConfiguration>,
  callback: ReturnType<typeof parseShopeeCallback>,
): Promise<CallbackOutcome> {
  const enabled = config?.SHOPEE_ENABLED === 'true' && config.SHOPEE_CALLBACK_MODE === 'automatic';
  const result = enabled ? 'expired' : 'unavailable';
  if (!session || needsFirstPassword(session.user)) {
    return { result, origin: 'loja-pronta' };
  }

  const userId = session.user.id;
  const sessionId = session.session.id;
  const [{ products }, savedOrigin] = await Promise.all([
    getStudentProducts(userId),
    callback ? getShopeeAuthorizationOrigin(userId, sessionId, callback.state) : null,
  ]);
  const origin =
    savedOrigin ??
    (products.includes('sll') && !products.includes('loja-pronta') ? 'sll' : 'loja-pronta');
  if (
    !enabled ||
    !callback ||
    !savedOrigin ||
    !canUseShopee(config, userId, session.user.role) ||
    !products.includes(shopeeEntryProduct(savedOrigin))
  ) {
    return { result, origin };
  }

  try {
    return {
      result: await finishShopeeAuthorization({ ...callback, userId, sessionId }, config),
      origin,
    };
  } catch (error) {
    reportShopeeFailure('callback', error);
    return { result: 'failed', origin };
  }
}

export async function GET(request: Request) {
  try {
    const visit = await visitForRoute('shopeeCallback');
    if (visit.status === 'over') {
      return redirectCallback(VISIT_OVER_PATH);
    }

    if (visit.status === 'refused') {
      return redirectCallback(`${VISIT_BLOCKED_PATH}?acao=shopeeCallback`);
    }

    const session = await getActiveSession();
    const config = getShopeeConfiguration();
    const callback = parseShopeeCallback(new URL(request.url).searchParams);
    const outcome = await authorizationResult(session, config, callback);
    return redirectCallback(`${shopeeConnectionPath(outcome.origin)}?resultado=${outcome.result}`);
  } catch (error) {
    reportShopeeFailure('callback', error);
    return redirectCallback(`${shopeeConnectionPath('loja-pronta')}?resultado=failed`);
  }
}
