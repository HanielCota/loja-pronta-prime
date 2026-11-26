import { getSellBridgeMe, SellBridgeError } from '../src/features/sellbridge/server/client';

try {
  const { data, headers } = await getSellBridgeMe();
  console.log(
    JSON.stringify({
      scopes: data.key.scopes,
      expiresAt: data.key.expiresAt,
      requestsPerMinute: data.rateLimit.requestsPerMinute,
      rateLimitHeaders: headers,
    }),
  );
} catch (error) {
  const message =
    error instanceof SellBridgeError
      ? error.message
      : 'Unable to verify the SellBridge connection.';
  console.error(message);
  process.exitCode = 1;
}
