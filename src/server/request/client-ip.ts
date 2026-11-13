import { headers } from 'next/headers';
import { env } from '@/config/env';
import { forwardedRateLimitIdentity } from '@/lib/forwarded-client-ip';

/**
 * Each trusted proxy appends its peer address. With N trusted proxies, the client's address is
 * at position N from the right. Return an IPv4 address or IPv6 /64 for rate limiting.
 * Without trusted proxies, a directly exposed server can receive caller-supplied headers.
 */
export async function getClientRateLimitIdentity(
  requestHeaders?: Pick<Headers, 'get'>,
): Promise<string | undefined> {
  const hops = env.TRUSTED_PROXY_HOPS;
  if (hops === 0) {
    return undefined;
  }

  const source = requestHeaders ?? (await headers());
  return forwardedRateLimitIdentity(source.get('x-forwarded-for'), hops);
}
