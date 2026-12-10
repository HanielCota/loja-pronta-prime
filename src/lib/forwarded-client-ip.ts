import { isIP } from 'node:net';

/**
 * Endereço do cliente, lido na posição dada pelos proxies confiáveis (nunca o primeiro da lista,
 * que quem chama escolhe). IPv6 volta canônico; IPv4 mapeado vira o IPv4.
 */
export function forwardedClientAddress(
  chain: string | null,
  trustedHops: number,
): string | undefined {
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

  if (family !== 6 || address.includes('%')) {
    return undefined;
  }

  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (mapped) {
    const high = Number.parseInt(mapped[1]!, 16);
    const low = Number.parseInt(mapped[2]!, 16);
    return `${high >>> 8}.${high & 255}.${low >>> 8}.${low & 255}`;
  }

  return canonical;
}

/**
 * Identidade pro limite de tentativas, lida na posição dada pelos proxies confiáveis. IPv6 vira a
 * rede /64 (um aparelho troca de endereço dentro dela à vontade); IPv4 mapeado vira o IPv4.
 */
export function forwardedRateLimitIdentity(
  chain: string | null,
  trustedHops: number,
): string | undefined {
  const address = forwardedClientAddress(chain, trustedHops);
  if (address === undefined || isIP(address) === 4) {
    return address;
  }

  const canonical = address;
  const [leading, trailing] = canonical.split('::');
  const groups = leading ? leading.split(':').slice(0, 4) : [];
  const trailingGroups = trailing ? trailing.split(':') : [];
  // O trecho depois do "::" ocupa os últimos dos oito grupos do IPv6.
  const trailingStart = 8 - trailingGroups.length;
  while (groups.length < 4) {
    groups.push(trailingGroups[groups.length - trailingStart] ?? '0');
  }

  return `${groups.join(':')}::/64`;
}
