import { headers } from 'next/headers';
import { env } from '@/config/env';
import { forwardedClientIp } from '@/lib/forwarded-client-ip';

/**
 * Each trusted proxy appends its peer address. With N trusted proxies, the client's address is
 * at position N from the right. When there are no trusted proxies, leave the IP unknown because
 * a directly exposed Next server can receive a caller-supplied header.
 */
export async function getClientIp(): Promise<string | undefined> {
  const hops = env.TRUSTED_PROXY_HOPS;
  if (hops === 0) {
    return undefined;
  }

  const requestHeaders = await headers();
  return forwardedClientIp(requestHeaders.get('x-forwarded-for'), hops);
}
