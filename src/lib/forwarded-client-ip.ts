import { isIP } from 'node:net';

/** Read the client address at the position established by the trusted proxy chain. */
export function forwardedClientIp(chain: string | null, trustedHops: number): string | undefined {
  if (chain === null || !Number.isSafeInteger(trustedHops) || trustedHops < 1) {
    return undefined;
  }

  let end = chain.length;
  for (let hop = 1; hop < trustedHops; hop += 1) {
    if (end === 0) {
      return undefined;
    }

    end = chain.lastIndexOf(',', end - 1);
    if (end < 0) {
      return undefined;
    }
  }

  const start = end === 0 ? 0 : chain.lastIndexOf(',', end - 1) + 1;
  const address = chain.slice(start, end).trim();
  const family = isIP(address);
  if (family === 4) {
    return address;
  }

  if (family === 6 && !address.includes('%')) {
    return new URL(`http://[${address}]`).hostname.slice(1, -1);
  }

  return undefined;
}
