import { describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { shopeeConfigurationSchema } from '../authorization';
import { ShopeeApiError, trackShopeeAccess } from './client';
import { addShopeeItem, readShopeeResource, uploadShopeeMedia } from './resources';

// Nenhum teste chama a Shopee: o transporte é sempre local.
const config = shopeeConfigurationSchema.parse({
  SHOPEE_ENABLED: 'true',
  SHOPEE_PARTNER_ID: '123',
  SHOPEE_PARTNER_KEY: 'test-key',
  SHOPEE_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
});
const shop = () => ({ shopId: 456, accessToken: 'test-token' });
const transport = (handler: (url: URL, init: RequestInit) => Response | Promise<Response>) =>
  ((url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve().then(() => handler(new URL(String(url)), init ?? {}))) as typeof fetch;
const info = z.object({ shop_name: z.string() });
const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ShopeeApiError) return error;
    throw error;
  }
  throw new Error('A chamada deveria falhar.');
};

describe('recursos da Shopee', () => {
  it('assina a chamada de loja na origem fixa', async () => {
    let seen: URL | undefined;
    const result = await readShopeeResource(
      config,
      shop(),
      '/api/v2/shop/get_shop_info',
      info,
      { extra: '1' },
      transport((url) => {
        seen = url;
        return Response.json({ error: '', shop_name: 'Loja' });
      }),
    );
    expect(result).toEqual({ shop_name: 'Loja' });
    expect(seen?.origin).toBe('https://partner.shopeemobile.com');
    const timestamp = seen?.searchParams.get('timestamp');
    expect(seen?.searchParams.get('sign')).toBe(
      createHmac('sha256', 'test-key')
        .update(`123/api/v2/shop/get_shop_info${timestamp}test-token456`)
        .digest('hex'),
    );
    expect(seen?.searchParams.get('extra')).toBe('1');
    expect(seen?.searchParams.get('shop_id')).toBe('456');
  });

  it('recusa caminhos de leitura fora da lista sem chamar a API', async () => {
    let calls = 0;
    const error = await failure(
      readShopeeResource(
        config,
        shop(),
        '/api/v2/product/delete_item' as '/api/v2/shop/get_shop_info',
        info,
        {},
        transport(() => {
          calls++;
          return Response.json({ error: '' });
        }),
      ),
    );
    expect(error.reason).toBe('rejected');
    expect(calls).toBe(0);
  });

  it('repete uma leitura após 429 respeitando o Retry-After', async () => {
    let calls = 0;
    const result = await readShopeeResource(
      config,
      shop(),
      '/api/v2/shop/get_shop_info',
      info,
      {},
      transport(() => {
        calls++;
        return calls === 1
          ? new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
          : Response.json({ error: '', shop_name: 'Loja' });
      }),
    );
    expect(result.shop_name).toBe('Loja');
    expect(calls).toBe(2);
  });

  it('desiste da leitura depois de três tentativas', async () => {
    let calls = 0;
    const error = await failure(
      readShopeeResource(
        config,
        shop(),
        '/api/v2/shop/get_shop_info',
        info,
        {},
        transport(() => {
          calls++;
          return new Response(null, { status: 503, headers: { 'Retry-After': '0' } });
        }),
      ),
    );
    expect(error.reason).toBe('unavailable');
    expect(calls).toBe(3);
  });

  it('não repete quando a Shopee pede espera longa demais', async () => {
    let calls = 0;
    await failure(
      readShopeeResource(
        config,
        shop(),
        '/api/v2/shop/get_shop_info',
        info,
        {},
        transport(() => {
          calls++;
          return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
        }),
      ),
    );
    expect(calls).toBe(1);
  });

  it('nunca repete uma escrita, mesmo com falha passageira', async () => {
    let calls = 0;
    const error = await failure(
      addShopeeItem(
        config,
        shop(),
        { item_sku: 'sku' },
        transport(() => {
          calls++;
          return new Response(null, { status: 503 });
        }),
      ),
    );
    expect(error.reason).toBe('unavailable');
    expect(calls).toBe(1);
  });

  it('não repete erro de negócio e separa token recusado de outros erros', async () => {
    let calls = 0;
    const business = await failure(
      readShopeeResource(
        config,
        shop(),
        '/api/v2/shop/get_shop_info',
        info,
        {},
        transport(() => {
          calls++;
          return Response.json({ error: 'error_param', message: 'test-token inválido' });
        }),
      ),
    );
    expect(calls).toBe(1);
    expect(business.reason).toBe('rejected');
    expect(business.authorization).toBe(false);
    expect(business.message).not.toContain('test-token');

    const lost = await failure(
      readShopeeResource(
        config,
        shop(),
        '/api/v2/shop/get_shop_info',
        info,
        {},
        transport(() => Response.json({ error: 'error_auth' }, { status: 403 })),
      ),
    );
    expect(lost.reason).toBe('rejected');
    expect(lost.authorization).toBe(true);
  });

  it('avisa o dono do acesso uma vez quando o token é recusado', async () => {
    const access = shop();
    let lost = 0;
    trackShopeeAccess(access, async () => {
      lost++;
    });
    const rejected = transport(() => Response.json({ error: 'invalid_acceess_token' }));
    await failure(
      readShopeeResource(config, access, '/api/v2/shop/get_shop_info', info, {}, rejected),
    );
    await failure(
      readShopeeResource(config, access, '/api/v2/shop/get_shop_info', info, {}, rejected),
    );
    expect(lost).toBe(1);

    const other = shop();
    let otherLost = 0;
    trackShopeeAccess(other, async () => {
      otherLost++;
    });
    await failure(
      readShopeeResource(
        config,
        other,
        '/api/v2/shop/get_shop_info',
        info,
        {},
        transport(() => Response.json({ error: 'error_param' })),
      ),
    );
    expect(otherLost).toBe(0);
  });

  it('erro de rede não expõe o endereço com o token', async () => {
    const error = await failure(
      readShopeeResource(
        config,
        shop(),
        '/api/v2/shop/get_shop_info',
        info,
        {},
        transport((url) => {
          throw Object.assign(new Error(`timeout ${url}`), { name: 'TimeoutError' });
        }),
      ),
    );
    expect(error.reason).toBe('unavailable');
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain('test-token');
  });

  it('envia a imagem com assinatura pública e lê o identificador', async () => {
    let seen: URL | undefined;
    const uploaded = await uploadShopeeMedia(
      config,
      shop(),
      new Uint8Array([1, 2, 3]),
      transport((url) => {
        seen = url;
        return Response.json({
          error: '',
          response: {
            image_info: {
              image_id: 'img-1',
              image_url_list: [{ image_url: 'https://cf.shopee.com.br/file/img-1' }],
            },
          },
        });
      }),
    );
    expect(uploaded).toEqual({ id: 'img-1', url: 'https://cf.shopee.com.br/file/img-1' });
    expect(seen?.searchParams.has('access_token')).toBe(false);
  });
});
