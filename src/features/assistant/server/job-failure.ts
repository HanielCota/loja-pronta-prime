import { ShopeeApiError } from '@/features/shopee/server/client';
import { databaseErrorMetadata } from '@/server/db/error';

export function assistantFailureDetails(error: unknown) {
  if (error instanceof ShopeeApiError) {
    return { reason: error.reason, httpStatus: error.httpStatus };
  }

  const database = databaseErrorMetadata(error);
  if (database) {
    return {
      reason: 'internal' as const,
      source: 'database' as const,
      ...database,
    };
  }

  return { reason: 'internal' as const };
}
