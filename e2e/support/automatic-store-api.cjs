const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== 'https://sellbridge.example.invalid') return originalFetch(input, init);
  if (url.pathname === '/api/dev/v1/shopee-connections' && init?.method === 'POST') {
    return Response.json({
      data: {
        connectionId: crypto.randomUUID(),
        authorizationUrl: 'https://open.shopee.com/auth?test',
        expiresAt: new Date(Date.now() + 300000).toISOString(),
      },
    });
  }
  if (url.pathname.startsWith('/api/dev/v1/accounts/')) {
    return Response.json({
      data: {
        outcome: 'created',
        organizationId: 'test',
        shopeeStore: { storeId: 'store-test', shopId: '1234' },
      },
    });
  }
  return Response.json({ code: 'unknown_request' }, { status: 404 });
};
