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

let entryPermission: { until: number; allowed: Promise<boolean> } | undefined;

export function canCreateSellBridgeEntryLink() {
  if (!entryPermission || entryPermission.until <= Date.now()) {
    entryPermission = {
      until: Date.now() + 60_000,
      allowed: getSellBridgeMe(sellBridgePageOptions).then(
        ({ data }) => data.key.scopes.includes('links:create'),
        () => false,
      ),
    };
  }

  return entryPermission.allowed;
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
