import { describe, expect, test } from 'bun:test';
import {
  createAutomaticSetup,
  createPartnerAccount,
  OWNER_CONFIRMATION_REQUIRED,
  PartnerApiError,
  readCurrentTerms,
  readPartnerAccount,
  registerWebhookEndpoint,
  sellBridgeEventsUrl,
  recordPartnerConsents,
  startShopeeConnection,
  type PartnerFetch,
} from './partner-api';

/**
 * A small SellBridge stand-in that answers like the contract (docs/marketplaces/
 * loja-pronta-automatic-flow.md in SellBridge). Test code only.
 */
function json(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

const pending: PartnerFetch = async () =>
  json(409, { code: 'owner_confirmation_required', title: 'Conta não confirmada' });

const refusing: PartnerFetch = async () =>
  json(400, {
    code: 'validation_failed',
    issues: [{ path: 'body.products.0.description', message: 'Curta demais' }],
  });

const linkedAccount: PartnerFetch = async () =>
  json(200, {
    data: { outcome: 'linked_by_email', organizationId: 'org-9', ownerConfirmed: false },
  });

const offline: PartnerFetch = async () => {
  throw new TypeError('fetch failed');
};

const garbled: PartnerFetch = async () => json(201, { data: { setupId: 'not-a-uuid' } });

const terms =
  (url: string): PartnerFetch =>
  async () =>
    json(200, { data: { version: '2026-11-01', url } });

const accountWithShop =
  (shopUrl: string): PartnerFetch =>
  async () =>
    json(200, {
      data: {
        outcome: 'created',
        organizationId: 'org-1',
        shopeeStore: { storeId: 's1', shopId: 7, shopUrl },
      },
    });

function sellBridgeStandIn() {
  const calls: { method: string; path: string; headers: Headers; body: unknown }[] = [];
  const idempotency = new Map<string, string>();
  const linked = new Set<string>();
  const fetcher: PartnerFetch = async (url, init) => {
    const { pathname } = new URL(url);
    const headers = new Headers(init.headers);
    const raw = typeof init.body === 'string' ? init.body : '';
    const body: unknown = raw === '' ? null : JSON.parse(raw);
    const method = init.method ?? 'GET';
    calls.push({ method, path: pathname, headers, body });

    if (headers.get('authorization') !== 'Bearer sb_dev_test') {
      return json(401, { code: 'invalid_token' });
    }
    const key = headers.get('idempotency-key');
    if (key !== null) {
      const previous = idempotency.get(key);
      if (previous !== undefined && previous !== raw)
        return json(409, { code: 'idempotency_conflict' });
      idempotency.set(key, raw);
    }

    if (method === 'POST' && pathname === '/api/dev/v1/accounts') {
      const { subject, email } = body as { subject: string; email: string };
      if (email.endsWith('@fornecedor.test')) {
        return json(200, {
          data: { outcome: 'needs_support', organizationId: null, supportTicketId: 'ticket-1' },
        });
      }
      const again = linked.has(subject);
      linked.add(subject);
      return json(again ? 200 : 201, {
        data: { outcome: 'created', organizationId: 'org-1', supportTicketId: null },
      });
    }
    if (method === 'GET' && pathname === '/api/dev/v1/terms/current') {
      return json(200, { data: { version: '2026-11-01', url: 'https://sellbridge.test/termos' } });
    }
    if (method === 'POST' && pathname.endsWith('/consents')) {
      const { termsVersion } = body as { termsVersion: string };
      if (termsVersion !== '2026-11-01') {
        return json(422, { code: 'terms_version_outdated', currentVersion: '2026-11-01' });
      }
      return json(200, { data: { termsVersion, publishAuthorizedAt: '2026-12-10T07:10:00Z' } });
    }
    if (method === 'POST' && pathname === '/api/dev/v1/shopee-connections') {
      return json(201, {
        data: {
          connectionId: '0b9c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4',
          authorizationUrl: 'https://sellbridge.test/demo/shopee-authorize',
          expiresAt: '2026-12-10T07:35:00Z',
        },
      });
    }
    if (method === 'POST' && pathname === '/api/dev/v1/store-setups') {
      return json(201, {
        data: {
          setupId: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
          status: 'queued',
          products: [
            { productId: 'p1', status: 'queued', code: null },
            { productId: 'p2', status: 'skipped', code: 'no_stock' },
          ],
        },
      });
    }
    return json(404, { code: 'not_found' });
  };
  return { fetcher, calls };
}

const options = (fetcher: PartnerFetch) => ({
  fetcher,
  origin: 'https://sellbridge.test',
  key: 'sb_dev_test',
});

const purchase = {
  subject: 'user-1',
  email: 'aluna@example.com',
  name: 'Maria Silva',
  purchase: { transaction: 'HP1', productUcode: 'uc-1', purchasedAt: '2026-12-10T07:00:00Z' },
};

describe('partner api', () => {
  test('creates the account with a stable idempotency key, and a repeat stays safe', async () => {
    const standIn = sellBridgeStandIn();

    const first = await createPartnerAccount(purchase, options(standIn.fetcher));
    const second = await createPartnerAccount(purchase, options(standIn.fetcher));

    expect(first.outcome).toBe('created');
    expect(second.organizationId).toBe('org-1');
    expect(standIn.calls[0]?.headers.get('idempotency-key')).toBe('account:user-1');
  });

  test('reports needs_support as an outcome, not an error', async () => {
    const standIn = sellBridgeStandIn();

    const answer = await createPartnerAccount(
      { ...purchase, email: 'dono@fornecedor.test' },
      options(standIn.fetcher),
    );

    expect(answer).toEqual({
      outcome: 'needs_support',
      organizationId: null,
      supportTicketId: 'ticket-1',
    });
  });

  test('exposes the problem code of a refused call', async () => {
    const standIn = sellBridgeStandIn();

    const refused = recordPartnerConsents(
      'user-1',
      {
        termsVersion: 'old',
        publishAuthorization: {
          text: 'x',
          textVersion: '1',
          acceptedAt: '2026-12-10T07:10:00Z',
          ip: null,
          userAgent: null,
        },
      },
      options(standIn.fetcher),
    );

    expect(refused).rejects.toMatchObject({ code: 'terms_version_outdated', status: 422 });
  });

  test('keeps the refused fields of a validation problem for the log', async () => {
    const refused = createAutomaticSetup(
      { subject: 'user-1', supplierId: 'sup-1', mode: 'automatic', products: [] },
      'auto-setup:user-1:conn',
      options(refusing),
    );

    expect(refused).rejects.toMatchObject({
      code: 'validation_failed',
      status: 400,
      fields: ['body.products.0.description'],
    });
  });

  test('retries consent with new request metadata and reads the original authorization time', async () => {
    const standIn = sellBridgeStandIn();
    const submit = (acceptedAt: string) =>
      recordPartnerConsents(
        'user-1',
        {
          termsVersion: '2026-11-01',
          publishAuthorization: {
            text: 'Autorizo a publicação.',
            textVersion: '1',
            acceptedAt,
            ip: '192.0.2.1',
            userAgent: 'test',
          },
        },
        options(standIn.fetcher),
      );

    const first = await submit('2026-12-10T07:10:00Z');
    expect(await submit('2026-12-10T07:11:00Z')).toEqual(first);
  });

  test('a linked account not yet confirmed refuses the Shopee connection with 409', async () => {
    const refused = startShopeeConnection('user-1', 'https://loja.test/volta', options(pending));

    expect(refused).rejects.toMatchObject({ code: OWNER_CONFIRMATION_REQUIRED, status: 409 });
  });

  test('reads ownerConfirmed from the account answer', async () => {
    const account = await readPartnerAccount('user-1', options(linkedAccount));

    expect(account.ownerConfirmed).toBe(false);
  });

  test('registers the events address with PUT and returns the secret once', async () => {
    const calls: { method: string; url: string; body: unknown; auth: string | null }[] = [];
    const fetcher: PartnerFetch = async (url, init) => {
      calls.push({
        method: init.method ?? 'GET',
        url,
        body: JSON.parse(typeof init.body === 'string' ? init.body : 'null'),
        auth: new Headers(init.headers).get('authorization'),
      });
      return json(200, {
        data: {
          url: 'https://loja.test/api/sellbridge/events',
          secret: 'whsec_x',
          createdAt: 'now',
        },
      });
    };

    const saved = await registerWebhookEndpoint(
      'https://loja.test/api/sellbridge/events',
      false,
      options(fetcher),
    );

    expect(calls).toEqual([
      {
        method: 'PUT',
        url: 'https://sellbridge.test/api/dev/v1/webhook-endpoint',
        body: { url: 'https://loja.test/api/sellbridge/events', rotate: false },
        auth: 'Bearer sb_dev_test',
      },
    ]);
    expect(saved.secret).toBe('whsec_x');
  });

  test('builds the events address and refuses plain HTTP in production', () => {
    expect(sellBridgeEventsUrl('https://loja.test', true)).toBe(
      'https://loja.test/api/sellbridge/events',
    );
    expect(sellBridgeEventsUrl('http://127.0.0.1:3100', false)).toBe(
      'http://127.0.0.1:3100/api/sellbridge/events',
    );
    expect(() => sellBridgeEventsUrl('http://loja.test', true)).toThrow('HTTPS');
    expect(() => sellBridgeEventsUrl('not a url', true)).toThrow('valid URL');
  });

  test('marks network failures and 5xx as retryable', async () => {
    const failure = await readCurrentTerms(options(offline)).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PartnerApiError);
    expect((failure as PartnerApiError).retryable).toBe(true);
    expect(new PartnerApiError('terms_not_accepted', 412).retryable).toBe(false);
  });

  test('refuses to call without a developer key', async () => {
    const standIn = sellBridgeStandIn();

    expect(
      readCurrentTerms({
        fetcher: standIn.fetcher,
        origin: 'https://sellbridge.test',
        key: 'nope',
      }),
    ).rejects.toMatchObject({ code: 'not_configured' });
  });

  test('starts the Shopee connection and sends an automatic setup', async () => {
    const standIn = sellBridgeStandIn();

    const connection = await startShopeeConnection(
      'user-1',
      'https://membros.test/minha-loja/shopee/retorno',
      options(standIn.fetcher),
    );
    const setup = await createAutomaticSetup(
      {
        subject: 'user-1',
        supplierId: 'sup-1',
        mode: 'automatic',
        products: [
          { productId: 'p1', title: 'Copo', description: 'Copo bonito', priceCents: 2990 },
        ],
      },
      'auto-setup:user-1:conn',
      options(standIn.fetcher),
    );

    expect('authorizationUrl' in connection).toBe(true);
    expect(setup.products.map((product) => product.status)).toEqual(['queued', 'skipped']);
    expect(standIn.calls.at(-1)?.body).toMatchObject({ mode: 'automatic' });
  });

  test('treats a 2xx without a readable answer as uncertain, to repeat with the same key', async () => {
    const failure = await createAutomaticSetup(
      { subject: 'user-1', supplierId: 'sup-1', mode: 'automatic', products: [] },
      'auto-setup:user-1:conn',
      options(garbled),
    ).catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'invalid_response', status: 201 });
    expect((failure as PartnerApiError).retryable).toBe(true);
  });

  test('accepts only https links from SellBridge', async () => {
    expect((await readCurrentTerms(options(terms('https://sellbridge.test/termos')))).url).toBe(
      'https://sellbridge.test/termos',
    );
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'http://sellbridge.test/t']) {
      await expect(readCurrentTerms(options(terms(url)))).rejects.toMatchObject({
        code: 'invalid_response',
      });
    }
    const safe = await readPartnerAccount(
      'user-1',
      options(accountWithShop('https://shopee.com.br/x')),
    );
    expect(safe.shopeeStore?.shopUrl).toBe('https://shopee.com.br/x');
    const unsafe = await readPartnerAccount(
      'user-1',
      options(accountWithShop('javascript:alert(1)')),
    );
    expect(unsafe.shopeeStore?.shopUrl).toBeNull();
    expect(unsafe.shopeeStore?.shopId).toBe('7');
  });
});
