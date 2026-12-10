import { NextResponse } from 'next/server';
import { recoverShopeeConnection } from '@/features/automatic-store/server/flow';
import { readStoreProgress } from '@/features/automatic-store/server/progress';
import { readProductAccess } from '@/features/products/server/access';

/**
 * O card de progresso e a página de volta da Shopee perguntam aqui (a cada poucos segundos).
 * `?recuperar=1` pergunta ao SellBridge quando o aviso da loja ligada não chegou.
 */
export async function GET(request: Request) {
  // Só quem tem a Loja Pronta ativa: depois de um reembolso, nada mais vai ao SellBridge daqui.
  const access = await readProductAccess('loja-pronta');
  if (access === null) {
    return NextResponse.json({ error: 'Entre de novo.' }, { status: 401 });
  }
  const userId = access.session.user.id;
  const recover = new URL(request.url).searchParams.get('recuperar') === '1';
  let progress = await readStoreProgress(userId);
  if (recover && progress?.step === 'shopee' && progress.connectionStatus === 'started') {
    if (await recoverShopeeConnection(userId)) progress = await readStoreProgress(userId);
  }
  return NextResponse.json(progress, { headers: { 'Cache-Control': 'no-store' } });
}
