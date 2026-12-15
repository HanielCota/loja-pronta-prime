import { isFeatureEnabled } from '@/config/feature-flags';
import { z } from 'zod';
import { readLimitedBody } from '@/lib/request-body';
import { BLING_API_URL, blingConfigurationSchema, type BlingConfiguration } from '../model';

let reportedIncompleteConfiguration = false;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1_000_000;

export function getBlingConfiguration() {
  const result = blingConfigurationSchema.safeParse(process.env);
  if (result.success) {
    return result.data;
  }

  // Only name invalid settings because their values may contain credentials.
  if (isFeatureEnabled('BLING_ENABLED') && !reportedIncompleteConfiguration) {
    reportedIncompleteConfiguration = true;
    const invalid = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    console.error(`[bling] Enabled with incomplete configuration: ${invalid}`);
  }

  return null;
}

export class BlingError extends Error {
  constructor(
    public readonly reason: 'unavailable' | 'authorization' | 'permission' | 'response' | 'company',
  ) {
    super(
      {
        unavailable: 'O Bling está indisponível. Tente novamente mais tarde.',
        authorization: 'Autorize a conta Bling novamente.',
        permission: 'O aplicativo Bling não tem permissão para consultar esses dados.',
        response: 'Não foi possível confirmar a resposta do Bling.',
        company: 'Autorize a conta Bling da empresa configurada.',
      }[reason],
    );
    this.name = 'BlingError';
  }
}

/** Log the stage and classified failure without provider messages or credentials. */
export function reportBlingFailure(
  stage: 'tokens' | 'company' | 'save' | 'callback' | 'refresh' | 'preview',
  error: unknown,
) {
  console.error(
    `[bling] Authorization failed: ${stage}:${error instanceof BlingError ? error.reason : 'unexpected'}`,
  );
}

async function requestJson(url: URL, init: RequestInit, fetcher: typeof fetch) {
  let response: Response;
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    response = await fetcher(url, {
      ...init,
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
  } catch {
    throw new BlingError('unavailable');
  }

  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    if (
      response.status === 401 ||
      (response.status === 400 && url.pathname.endsWith('/oauth/token'))
    ) {
      throw new BlingError('authorization');
    }

    if (response.status === 403) {
      throw new BlingError('permission');
    }

    throw new BlingError('unavailable');
  }

  try {
    const bytes = await readLimitedBody(response, MAX_RESPONSE_BYTES, signal);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new BlingError(signal.aborted ? 'unavailable' : 'response');
  }
}

const tokensSchema = z.object({
  access_token: z.string().min(1).max(16000),
  refresh_token: z.string().min(1).max(16000),
  // OAuth token_type is case-insensitive (RFC 6749, section 5.1).
  token_type: z.string().regex(/^Bearer$/i),
  expires_in: z
    .number()
    .int()
    .positive()
    .max(366 * 24 * 60 * 60),
});

/** Authorization codes and refresh tokens are single-attempt operations. */
export async function requestBlingTokens(
  config: BlingConfiguration,
  input: { code: string } | { refreshToken: string },
  fetcher: typeof fetch = fetch,
) {
  const body =
    'code' in input
      ? { grant_type: 'authorization_code', code: input.code }
      : { grant_type: 'refresh_token', refresh_token: input.refreshToken };
  const result = await requestJson(
    new URL(`${BLING_API_URL}/oauth/token`),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: '1.0',
        Authorization: `Basic ${Buffer.from(`${config.BLING_CLIENT_ID}:${config.BLING_CLIENT_SECRET}`).toString('base64')}`,
        'enable-jwt': '1',
      },
      body: new URLSearchParams(body).toString(),
    },
    fetcher,
  );
  const parsed = tokensSchema.safeParse(result);
  if (!parsed.success) {
    throw new BlingError('response');
  }

  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token,
    expiresAt: new Date(Date.now() + parsed.data.expires_in * 1000),
  };
}

/** Select from fixed provider endpoints before attaching the company token. */
export async function readBlingResource(
  accessToken: string,
  resource: 'company' | 'channels' | 'products',
  fetcher: typeof fetch = fetch,
) {
  const paths = {
    company: '/empresas/me/dados-basicos',
    channels: '/canais-venda',
    products: '/produtos',
  };
  const url = new URL(`${BLING_API_URL}${paths[resource]}`);
  if (resource === 'channels') {
    url.search = new URLSearchParams({
      'tipos[]': 'Shopee',
      situacao: '1',
      pagina: '1',
      limite: '100',
    }).toString();
  }

  if (resource === 'products') {
    url.search = new URLSearchParams({
      criterio: '2',
      tipo: 'P',
      pagina: '1',
      limite: '20',
    }).toString();
  }

  return requestJson(
    url,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'enable-jwt': '1',
        Accept: 'application/json',
      },
    },
    fetcher,
  );
}
