import { after, NextResponse } from 'next/server';
import {
  attachPurchaseCpf,
  processPendingSellBridgeAccounts,
} from '@/features/automatic-store/server/flow';
import { rawPurchaseCpf } from '@/features/automatic-store/purchase-cpf';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { hotmartSettings } from '@/server/db/schema';
import { parseHotmartEvent } from '@/features/hotmart/event';
import { decryptHottok, verifyHottok } from '@/features/hotmart/server/secret';
import {
  HotmartWebhookCredentialChangedError,
  isRetryableHotmartResult,
  processHotmartEvent,
} from '@/features/hotmart/server/process-event';
import { HOTMART_TOKEN_MAX_LENGTH } from '@/features/hotmart/settings-input';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';
import { revalidateAdminOverview } from '@/features/admin/server/overview-cache';

const MAX_WEBHOOK_BYTES = 64_000;
const BODY_TIMEOUT_MS = 10_000;

export async function POST(request: Request) {
  const received = request.headers.get('x-hotmart-hottok');
  if (!received || received.length > HOTMART_TOKEN_MAX_LENGTH) {
    return NextResponse.json({ error: 'Aviso não autorizado.' }, { status: 401 });
  }

  let setting:
    | Pick<typeof hotmartSettings.$inferSelect, 'encryptedHottok' | 'encryptedSecondaryHottok'>
    | undefined;
  try {
    setting = await db.query.hotmartSettings.findFirst({
      columns: { encryptedHottok: true, encryptedSecondaryHottok: true },
      where: eq(hotmartSettings.id, 'main'),
    });
  } catch (error) {
    // Banco fora do ar: erro temporário mantém a Hotmart reenviando o aviso.
    console.error('[hotmart] Could not load webhook credentials.', {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return NextResponse.json({ error: 'Integração indisponível.' }, { status: 503 });
  }

  if (!setting) {
    return NextResponse.json({ error: 'Integração não configurada.' }, { status: 503 });
  }

  // O token que autorizou o aviso vira a versão da credencial: se ele for trocado no painel
  // durante o processamento, o aviso é recusado em vez de mexer no acesso.
  let credentialVersion: string | undefined;
  let unreadable = false;
  for (const encrypted of [setting.encryptedHottok, setting.encryptedSecondaryHottok]) {
    if (encrypted === null) {
      continue;
    }

    try {
      if (verifyHottok(received, decryptHottok(encrypted)) && credentialVersion === undefined) {
        credentialVersion = encrypted;
      }
    } catch {
      unreadable = true;
    }
  }

  if (unreadable) {
    console.error('[hotmart] A saved token could not be decrypted. Re-enter it in /admin/hotmart.');
  }

  if (credentialVersion === undefined) {
    if (unreadable) {
      return NextResponse.json({ error: 'Integração indisponível.' }, { status: 503 });
    }

    return NextResponse.json({ error: 'Aviso não autorizado.' }, { status: 401 });
  }

  const timeout = AbortSignal.timeout(BODY_TIMEOUT_MS);
  const signal = AbortSignal.any([request.signal, timeout]);
  let data: unknown;
  try {
    const bytes = await readLimitedBody(request, MAX_WEBHOOK_BYTES, signal);
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: 'Aviso muito grande.' }, { status: 413 });
    }

    if (timeout.aborted && error === timeout.reason) {
      return NextResponse.json({ error: 'Tempo esgotado ao receber o aviso.' }, { status: 503 });
    }

    return NextResponse.json({ error: 'Aviso inválido.' }, { status: 400 });
  }

  const parsed = parseHotmartEvent(data);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Aviso incompleto.' }, { status: 400 });
  }

  try {
    const result = await processHotmartEvent(parsed.data, credentialVersion);
    try {
      revalidateAdminOverview();
    } catch (error) {
      // O aviso já foi gravado; o painel também se atualiza sozinho depois de um tempo.
      console.error('[hotmart] Could not invalidate the administrative overview.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }

    // A mesma lista que o processamento reabre: responder 200 a um deles faria a Hotmart parar de
    // reenviar, e uma compra sem data ficaria sem acesso para sempre.
    // The SellBridge account is created outside the purchase so it never blocks the access.
    const buyerCpf = rawPurchaseCpf(data);
    after(() =>
      attachPurchaseCpf(buyerCpf?.transaction ?? '', buyerCpf?.cpf ?? null)
        .then(processPendingSellBridgeAccounts)
        .catch((error: unknown) => {
          console.error('[sellbridge] Pending accounts could not be sent.', {
            errorKind: error instanceof Error ? error.name : typeof error,
          });
        }),
    );
    return NextResponse.json({ result }, { status: isRetryableHotmartResult(result) ? 503 : 200 });
  } catch (error) {
    if (error instanceof HotmartWebhookCredentialChangedError) {
      return NextResponse.json({ error: 'Aviso não autorizado.' }, { status: 401 });
    }

    console.error('[hotmart] Webhook processing failed.', {
      eventType: parsed.data.event,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return NextResponse.json({ error: 'Não foi possível processar o aviso.' }, { status: 500 });
  }
}
