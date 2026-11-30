import { requireStudent } from '@/features/products/server/access';
import {
  sellBridgeConnection,
  sellBridgeStartPath,
} from '@/features/sellbridge/server/loja-pronta-bridge';

export async function GET() {
  await requireStudent(sellBridgeStartPath);
  const connection = sellBridgeConnection();
  const destination = connection
    ? new URL('/api/auth/loja-pronta/start', connection.origin).href
    : '/loja-pronta';

  return new Response(null, {
    status: 303,
    headers: {
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      Location: destination,
    },
  });
}
