import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { z } from 'zod';
import {
  getShopeeConfiguration,
  readShopeeJson,
  requestShopeeTokens,
  ShopeeApiError,
} from './client';
import { addShopeeItem, readShopeeResource, uploadShopeeMedia } from './resources';

const names = [
  'SHOPEE_PARTNER_ID',
  'SHOPEE_PARTNER_KEY',
  'SHOPEE_TOKEN_ENCRYPTION_KEY',
  'SHOPEE_ENVIRONMENT',
  'SHOPEE_ENABLED',
  'SHOPEE_CALLBACK_MODE',
  'SHOPEE_REDIRECT_URI',
  'SHOPEE_PILOT_USER_IDS',
] as const;
const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
beforeEach(() => {
  process.env.SHOPEE_PARTNER_ID = '123';
  process.env.SHOPEE_PARTNER_KEY = 'test-key';
  process.env.SHOPEE_TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32);
  process.env.SHOPEE_ENVIRONMENT = 'live';
  process.env.SHOPEE_ENABLED = 'false';
  delete process.env.SHOPEE_CALLBACK_MODE;
  delete process.env.SHOPEE_REDIRECT_URI;
  delete process.env.SHOPEE_PILOT_USER_IDS;
});
afterEach(() => {
  for (const name of names) {
    const value = previous[name];
    if (value === undefined) {
      delete process.env[name];
      continue;
    }
    process.env[name] = value;
  }
});

// Inject the transport so these tests never contact Shopee.
const transport = (handler: (url: string, init: RequestInit) => Response | Promise<Response>) =>
  ((url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(url), init ?? {}))) as typeof fetch;

describe('Shopee client', () => {
  it('skips the API without complete configuration', async () => {
    delete process.env.SHOPEE_PARTNER_KEY;
    expect(getShopeeConfiguration()).toBeNull();
    let calls = 0;
    await expect(
      requestShopeeTokens(
        { kind: 'authorize', code: 'test-code', shopId: 456 },
        transport(() => {
          calls++;
          return new Response();
        }),
      ),
    ).rejects.toThrow('ainda não está disponível');
    expect(calls).toBe(0);
  });
  it('sends the code in the body and uses the returned lifetime', async () => {
    const start = Date.now();
    const tokens = await requestShopeeTokens(
      { kind: 'authorize', code: 'test-code', shopId: 456 },
      transport((url, init) => {
        expect(new URL(url).origin).toBe('https://partner.shopeemobile.com');
        expect(url).not.toContain('test-code');
        expect(JSON.parse(String(init.body))).toEqual({
          partner_id: 123,
          shop_id: 456,
          code: 'test-code',
        });
        expect(init.redirect).toBe('error');
        return Response.json({
          error: '',
          access_token: 'access',
          refresh_token: 'refresh',
          expire_in: 60,
        });
      }),
    );
    expect(tokens.expiresAt.getTime()).toBeGreaterThanOrEqual(start + 60000);
    expect(tokens.refreshToken).toBe('refresh');
  });
  it('accepts the maximum token lifetime', async () => {
    const tokens = await requestShopeeTokens(
      { kind: 'authorize', code: 'test-code', shopId: 456 },
      transport(() =>
        Response.json({
          error: '',
          access_token: 'access',
          refresh_token: 'refresh',
          expire_in: 366 * 86_400,
        }),
      ),
    );
    expect(Number.isFinite(tokens.expiresAt.getTime())).toBe(true);
  });
  it('does not repeat a token rotation with an unknown outcome', async () => {
    let calls = 0;
    await expect(
      requestShopeeTokens(
        { kind: 'refresh', refreshToken: 'old-refresh', shopId: 456 },
        transport((url, init) => {
          calls++;
          expect(new URL(url).pathname).toBe('/api/v2/auth/access_token/get');
          expect(JSON.parse(String(init.body)).refresh_token).toBe('old-refresh');
          throw new Error('network secret');
        }),
      ),
    ).rejects.toThrow('Não foi possível falar');
    expect(calls).toBe(1);
  });
  it('redacts external responses and rejects incomplete tokens', async () => {
    for (const body of [
      { error: 'forbidden', message: 'secret' },
      { error: '', access_token: 'secret', expire_in: 60 },
      { access_token: 'secret', refresh_token: 'secret', expire_in: 60 },
      { error: '', access_token: 'secret', refresh_token: 'secret', expire_in: 0 },
      { error: '', access_token: 'secret', refresh_token: 'secret', expire_in: -1 },
      { error: '', access_token: 'secret', refresh_token: 'secret', expire_in: 1.5 },
      { error: '', access_token: 'secret', refresh_token: 'secret', expire_in: 366 * 86_400 + 1 },
      { error: '', access_token: 'secret', refresh_token: 'secret', expire_in: 1e13 },
    ]) {
      try {
        await requestShopeeTokens(
          { kind: 'authorize', code: 'test-code', shopId: 456 },
          transport(() => Response.json(body)),
        );
        throw new Error('The response should have been rejected.');
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect(String(error)).not.toContain('secret');
        expect(String(error)).not.toContain('should have been rejected');
      }
    }
  });
  it('classifies rate limits and service outages as temporary failures', async () => {
    for (const status of [429, 503]) {
      await expect(
        requestShopeeTokens(
          { kind: 'authorize', code: 'test-code', shopId: 456 },
          transport(() => new Response('', { status })),
        ),
      ).rejects.toThrow('Tente novamente mais tarde');
    }
  });
});

describe('readShopeeJson', () => {
  it('reads a body up to the byte limit', async () => {
    const body = JSON.stringify({ value: 'a'.repeat(88) });
    expect(body.length).toBe(100);
    expect(await readShopeeJson(new Response(body), 100)).toEqual({ value: 'a'.repeat(88) });
  });

  it('refuses one byte over the limit, counting bytes and not characters', async () => {
    const body = JSON.stringify({ value: 'a'.repeat(89) });
    await expect(readShopeeJson(new Response(body), 100)).rejects.toThrow('resposta');
    // Fifty accented characters contribute 100 bytes to the value.
    const accented = JSON.stringify({ value: 'é'.repeat(50) });
    await expect(readShopeeJson(new Response(accented), accented.length)).rejects.toThrow();
  });

  it('turns broken JSON into an invalid response', async () => {
    await expect(readShopeeJson(new Response('{'), 100)).rejects.toThrow();
    await expect(readShopeeJson(new Response(''), 100)).rejects.toThrow();
  });

  it('rejects malformed UTF-8 inside otherwise valid JSON', async () => {
    const bytes = new Uint8Array([0x22, 0xff, 0x22]);
    await expect(readShopeeJson(new Response(bytes), 100)).rejects.toMatchObject({
      reason: 'response',
    });
  });
});

describe('Shopee response lifecycle', () => {
  const operations = ['authorize', 'read', 'write', 'upload'] as const;
  type Operation = (typeof operations)[number];

  function request(operation: Operation, fetcher: typeof fetch) {
    const config = getShopeeConfiguration()!;
    const shop = { shopId: 456, accessToken: 'test-access' };
    switch (operation) {
      case 'authorize':
        return requestShopeeTokens({ kind: 'authorize', code: 'test-code', shopId: 456 }, fetcher);
      case 'read':
        return readShopeeResource(
          config,
          shop,
          '/api/v2/shop/get_shop_info',
          z.object({}),
          {},
          fetcher,
        );
      case 'write':
        return addShopeeItem(config, shop, {}, fetcher);
      case 'upload':
        return uploadShopeeMedia(config, shop, Uint8Array.of(1), fetcher);
    }
  }

  it.each([...operations])(
    'cancels an unavailable HTTP response from %s without reading it',
    async (operation) => {
      // Leituras repetem 429/5xx de propósito (ver readShopeeResource); aqui vale só a primeira.
      for (const status of [429, 503] as const) {
        let calls = 0;
        let canceled = false;
        const body = new ReadableStream({
          cancel() {
            canceled = true;
            throw new Error('Synthetic cancellation failure');
          },
        });
        const outcome = request(
          operation,
          transport(() => {
            calls++;
            if (calls > 1) throw new TypeError('stop retrying');
            return new Response(body, { status });
          }),
        );
        await expect(outcome).rejects.toBeInstanceOf(Error);
        expect(calls).toBeGreaterThanOrEqual(1);
        expect(canceled).toBe(true);
      }
    },
  );

  it.each([...operations])(
    'reads a refused HTTP response from %s once to classify it',
    async (operation) => {
      let calls = 0;
      await expect(
        request(
          operation,
          transport(() => {
            calls++;
            return Response.json({ error: 'error_permission' }, { status: 403 });
          }),
        ),
      ).rejects.toMatchObject({ reason: 'rejected', httpStatus: 403 });
      expect(calls).toBe(1);
    },
  );

  it.each([...operations])(
    'applies the request deadline after receiving %s headers',
    async (operation) => {
      const deadline = new AbortController();
      const timeout = spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
      let canceled = false;
      let calls = 0;
      try {
        await expect(
          request(
            operation,
            transport((_url, init) => {
              expect(init.signal).toBe(deadline.signal);
              calls++;
              return new Response(
                new ReadableStream(
                  {
                    pull() {
                      deadline.abort();
                    },
                    cancel() {
                      canceled = true;
                    },
                  },
                  { highWaterMark: 0 },
                ),
              );
            }),
          ),
        ).rejects.toMatchObject({ reason: 'unavailable' });
        expect(calls).toBe(1);
        expect(canceled).toBe(true);
      } finally {
        timeout.mockRestore();
      }
    },
  );

  it('uploads only the provided byte slice and preserves a guarded refusal', async () => {
    const config = getShopeeConfiguration()!;
    const shop = { shopId: 456, accessToken: 'test-access' };
    const image = Uint8Array.of(9, 1, 2, 8).subarray(1, 3);
    await expect(
      uploadShopeeMedia(
        config,
        shop,
        image,
        transport(async (_url, init) => {
          const part = (init.body as FormData).get('image') as File;
          expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([1, 2]);
          return Response.json({ error: '', response: { image_info: { image_id: 'uploaded' } } });
        }),
      ),
    ).resolves.toMatchObject({ id: 'uploaded' });
    await expect(
      uploadShopeeMedia(
        config,
        shop,
        image,
        transport(() => {
          throw new ShopeeApiError('rejected');
        }),
      ),
    ).rejects.toMatchObject({ reason: 'rejected' });
  });
});
