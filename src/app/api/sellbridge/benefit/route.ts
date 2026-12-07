import { z } from 'zod';
import {
  bridgeSubject,
  bridgeToken,
  consumeSellBridgeCode,
  findLojaProntaPurchase,
  isSellBridgeRequest,
  sellBridgeConnection,
} from '@/features/sellbridge/server/loja-pronta-bridge';
import { readLimitedBody } from '@/lib/request-body';

const requestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('exchange'), code: bridgeToken, verifier: bridgeToken }),
  z.object({ kind: z.literal('eligibility'), subject: bridgeSubject }),
]);
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  const connection = sellBridgeConnection();
  if (!connection || !isSellBridgeRequest(request, connection.secret)) {
    return new Response(null, { status: 404, headers });
  }

  // O pedido tem só alguns campos curtos: 4 KB sobra e impede um corpo enorme na memória.
  const body = await readLimitedBody(request, 4096)
    .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)) as unknown)
    .catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(null, { status: 400, headers });
  }

  if (parsed.data.kind === 'exchange') {
    const purchase = await consumeSellBridgeCode(parsed.data.code, parsed.data.verifier);
    return Response.json(purchase, { headers });
  }

  const purchase = await findLojaProntaPurchase(parsed.data.subject);
  return Response.json(purchase ? { expiresAt: purchase.expiresAt } : null, { headers });
}
