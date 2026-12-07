import { z } from 'zod';
import { SELLBRIDGE_ENTRY_ORIGINS } from '../catalog-links';
import {
  getSellBridgeMe,
  postSellBridgeEntryLink,
  sellBridgePageOptions,
  type SellBridgeOptions,
} from './client';

const trustedOrigins = new Set<string>(SELLBRIDGE_ENTRY_ORIGINS);
const entryLinkSchema = z.object({
  data: z.object({
    url: z.string().refine((value) => {
      if (!URL.canParse(value)) {
        return false;
      }

      const url = new URL(value);

      return trustedOrigins.has(url.origin) && !url.username && !url.password;
    }),
    expiresAt: z.iso.datetime({ offset: true }).refine((value) => Date.parse(value) > Date.now()),
  }),
});

type EntryPermission = { until: number; allowed: Promise<boolean> };

// Fica no processo, não no arquivo: cada rota do Next empacota o módulo de novo, e a consulta à
// API seria repetida por rota.
const runtime = globalThis as typeof globalThis & { sellBridgeEntryPermission?: EntryPermission };

/** A resposta da chave vale 1 minuto; uma falha de rede ou de limite, só 5 segundos. */
const ANSWER_CACHE_MS = 60_000;
const FAILURE_CACHE_MS = 5_000;

export function canCreateSellBridgeEntryLink(options: SellBridgeOptions = sellBridgePageOptions) {
  const cached = runtime.sellBridgeEntryPermission;

  if (cached && cached.until > Date.now()) {
    return cached.allowed;
  }

  const permission: EntryPermission = {
    until: Date.now() + ANSWER_CACHE_MS,
    allowed: getSellBridgeMe(options).then(
      ({ data }) => data.key.scopes.includes('links:create'),
      () => {
        permission.until = Math.min(permission.until, Date.now() + FAILURE_CACHE_MS);
        return false;
      },
    ),
  };
  runtime.sellBridgeEntryPermission = permission;

  return permission.allowed;
}

export async function createSellBridgeEntryLink(
  selection: { supplierId: string; productIds: string[] },
  options?: SellBridgeOptions,
) {
  const { result } = await postSellBridgeEntryLink(selection, entryLinkSchema, {
    ...sellBridgePageOptions,
    ...options,
  });

  return result.data.url;
}
