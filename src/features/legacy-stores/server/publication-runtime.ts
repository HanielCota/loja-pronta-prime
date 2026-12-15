import { isFeatureEnabled } from '@/config/feature-flags';
import { db } from '@/server/db';
import { readStorageObject } from '@/server/storage/read-object';
import { assertAssistantAccess } from '@/features/assistant/server/metrics';
import { readShopeeAccess } from '@/features/shopee/server/connection';
import { claimRecoveredPublication } from './publication-data';
import { executeRecoveredPublication } from './publication-worker';

export const recoveredPublicationEnabled = () =>
  isFeatureEnabled('SHOPEE_RECOVERED_PUBLICATION_ENABLED');
export async function processRecoveredPublication() {
  if (!recoveredPublicationEnabled()) return false;
  const row = await claimRecoveredPublication(db.$client);
  if (!row) return false;
  await executeRecoveredPublication(db.$client, row, {
    enabled: recoveredPublicationEnabled,
    assertAccess: (userId) => assertAssistantAccess(userId, 'loja-pronta'),
    readAccess: (userId, config, authorizationId) =>
      readShopeeAccess(userId, config, fetch, authorizationId),
    readImage: readStorageObject,
  });
  return true;
}
