import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { ShopeeApiError } from '@/features/shopee/server/client';

export function assistantFailureDetails(error: unknown) {
  if (error instanceof ShopeeApiError) {
    return { reason: error.reason, httpStatus: error.httpStatus };
  }

  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (cause instanceof DatabaseError) {
    const sqlState = cause.code;
    return {
      reason: 'internal' as const,
      source: 'database' as const,
      sqlState: sqlState && /^[A-Z0-9]{5}$/.test(sqlState) ? sqlState : undefined,
    };
  }

  return { reason: 'internal' as const };
}
