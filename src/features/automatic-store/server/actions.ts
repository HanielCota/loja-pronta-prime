'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from '@/config/env';
import { requireProductAction } from '@/features/products/server/access';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { AUTOMATIC_STORE_PATH, SHOPEE_RETURN_PATH } from '../journey';
import {
  acceptTermsAndAuthorization,
  beginShopeeConnection,
  chooseNiche,
  ConsentRefusedError,
  readJourney,
} from './flow';

const MAX_FIELD_LENGTH = 200;

function field(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim().slice(0, MAX_FIELD_LENGTH) : '';
}

async function requireStep(step: string) {
  const { userId } = await requireProductAction('loja-pronta');
  const journey = await readJourney(userId);
  if (journey === null || journey.step !== step) redirect(AUTOMATIC_STORE_PATH);
  return userId;
}

function clientAddress(list: Headers) {
  const forwarded = list.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const address = forwarded === '' ? (list.get('x-real-ip') ?? '') : forwarded;
  return address === '' ? null : address.slice(0, 64);
}

/** Termos das duas plataformas e a autorização: as duas caixas são obrigatórias. */
export async function acceptTermsAction(formData: FormData): Promise<void> {
  return runAsStudent('acceptTermsAction', async () => {
    const userId = await requireStep('terms');
    const termsVersion = field(formData, 'termsVersion');
    if (field(formData, 'terms') !== 'sim' || field(formData, 'authorize') !== 'sim') {
      redirect(`${AUTOMATIC_STORE_PATH}?erro=marcar`);
    }
    if (termsVersion === '') redirect(`${AUTOMATIC_STORE_PATH}?erro=indisponivel`);
    const list = await headers();
    try {
      await acceptTermsAndAuthorization(userId, {
        termsVersion,
        ip: clientAddress(list),
        userAgent: list.get('user-agent')?.slice(0, 500) ?? null,
      });
    } catch (error) {
      const outdated =
        error instanceof ConsentRefusedError && error.code === 'terms_version_outdated';
      redirect(`${AUTOMATIC_STORE_PATH}?erro=${outdated ? 'termos-novos' : 'indisponivel'}`);
    }
    redirect(AUTOMATIC_STORE_PATH);
  });
}

export async function chooseNicheAction(formData: FormData): Promise<void> {
  return runAsStudent('chooseNicheAction', async () => {
    const userId = await requireStep('niche');
    const saved = await chooseNiche(userId, field(formData, 'niche'));
    redirect(saved ? AUTOMATIC_STORE_PATH : `${AUTOMATIC_STORE_PATH}?erro=nicho`);
  });
}

function allowedAuthorizationUrl(value: string) {
  const url = new URL(value);
  const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  return url.protocol === 'https:' || (local && process.env.NODE_ENV !== 'production');
}

/** "Ligar minha loja": pede o endereço da Shopee ao SellBridge e manda a aluna para lá. */
export async function connectShopeeAction(): Promise<void> {
  return runAsStudent('connectShopeeAction', async () => {
    const userId = await requireStep('shopee');
    const returnUrl = new URL(SHOPEE_RETURN_PATH, env.BETTER_AUTH_URL).href;
    let destination: string | null;
    try {
      destination = await beginShopeeConnection(userId, returnUrl);
    } catch (error) {
      console.error('[sellbridge] Shopee connection could not start.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      redirect(`${AUTOMATIC_STORE_PATH}?erro=ligar`);
    }
    if (destination === null) redirect(AUTOMATIC_STORE_PATH);
    if (allowedAuthorizationUrl(destination) === false) {
      redirect(`${AUTOMATIC_STORE_PATH}?erro=ligar`);
    }
    redirect(destination);
  });
}
