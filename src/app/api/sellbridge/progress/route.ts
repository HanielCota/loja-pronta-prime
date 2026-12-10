import { NextResponse } from 'next/server';
import { getActiveSession } from '@/features/auth/server/session';
import { recoverShopeeConnection } from '@/features/automatic-store/server/flow';
import { readStoreProgress } from '@/features/automatic-store/server/progress';

/**
 * O card de progresso e a página de volta da Shopee perguntam aqui (a cada poucos segundos).
 * `?recuperar=1` pergunta ao SellBridge quando o aviso da loja ligada não chegou.
 */
export async function GET(request: Request) {
  const session = await getActiveSession();
  if (session === null) {
    return NextResponse.json({ error: 'Entre de novo.' }, { status: 401 });
  }
  const userId = session.user.id;
  const recover = new URL(request.url).searchParams.get('recuperar') === '1';
  let progress = await readStoreProgress(userId);
  if (recover && progress?.step === 'shopee' && progress.connectionStatus === 'started') {
    if (await recoverShopeeConnection(userId)) progress = await readStoreProgress(userId);
  }
  return NextResponse.json(progress, { headers: { 'Cache-Control': 'no-store' } });
}
