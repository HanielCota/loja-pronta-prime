import {
  PartnerApiError,
  registerWebhookEndpoint,
  sellBridgeEventsUrl,
} from '../src/features/automatic-store/server/partner-api';
import { reportFlowFailure } from '../src/features/automatic-store/server/report-failure';

// One-time setup: registers this app's events address with SellBridge and prints the signing
// secret once, for SELLBRIDGE_WEBHOOK_SECRET. The secret is written to stdout only, never logged.
async function main() {
  const rotate = process.argv.includes('--rotate');
  const appUrl = process.env.BETTER_AUTH_URL;
  if (appUrl === undefined || appUrl.trim() === '') {
    throw new Error('BETTER_AUTH_URL is not set; it is the public address of this application.');
  }

  const url = sellBridgeEventsUrl(appUrl.trim(), process.env.NODE_ENV === 'production');
  const saved = await registerWebhookEndpoint(url, rotate);
  console.log(`SellBridge events address saved: ${saved.url}`);
  if (saved.secret === null) {
    console.log(
      'The address already existed, so SellBridge kept the current signing secret. ' +
        'Run again with --rotate only if that secret was lost: the old one stops working.',
    );
    return;
  }

  console.log('Paste this value into SELLBRIDGE_WEBHOOK_SECRET now. It is shown only once:');
  console.log(saved.secret);
}

main().then(
  () => process.exit(0),
  async (error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`SellBridge events address was not saved: ${detail}`);
    await reportFlowFailure({
      failure: 'webhookRegistration',
      userId: null,
      code: error instanceof PartnerApiError ? error.code : 'unexpected',
      path: '/api/sellbridge/events',
    });
    process.exit(1);
  },
);
