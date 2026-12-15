import { isFeatureEnabled } from '@/config/feature-flags';
import { z } from 'zod';
import { readLimitedBody } from '@/lib/request-body';
import { signShopeeRequest } from '@/lib/shopee-protocol';
import { isShopeeAuthorizationError, parseRetryAfter } from '../api-policy';
import {
  shopeeApiOrigin,
  shopeeConfigurationSchema,
  type ShopeeConfiguration,
} from '../authorization';

let reportedIncompleteConfiguration = false;

export function getShopeeConfiguration() {
  const configured = shopeeConfigurationSchema.safeParse(process.env);
  if (configured.success) return configured.data;
  // Desligada é normal; ligada e incompleta é erro de configuração que precisa aparecer no log,
  // e não só virar "em breve" na tela. Só os nomes: os valores são segredos.
  if (isFeatureEnabled('SHOPEE_ENABLED') && !reportedIncompleteConfiguration) {
    reportedIncompleteConfiguration = true;
    const invalid = configured.error.issues.map((issue) => issue.path.join('.')).join(', ');
    console.error(`[shopee] SHOPEE_ENABLED=true, mas a configuração está incompleta: ${invalid}`);
  }
  return null;
}

/** Só etapa, motivo conhecido e status HTTP: mensagens externas podem conter códigos e tokens. */
export function reportShopeeFailure(
  stage: 'start' | 'callback' | 'authorize' | 'refresh',
  error: unknown,
) {
  const failure = error instanceof ShopeeApiError ? error : null;
  console.error('[shopee] Authorization operation failed.', {
    stage,
    reason: failure?.reason ?? 'unexpected',
    httpStatus: failure?.httpStatus,
    kind: error instanceof Error ? error.name : typeof error,
  });
}

const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  // Teto igual ao do Bling: um valor absurdo virava data inválida e a gravação falhava depois de
  // o código de autorização, que só vale uma vez, já ter sido gasto.
  expire_in: z
    .number()
    .int()
    .positive()
    .max(366 * 24 * 60 * 60),
});

type ShopeeApiErrorDetails = {
  /** A Shopee disse que o token da loja não vale mais: a aluna precisa autorizar de novo. */
  authorization?: boolean;
  /** Falha passageira (limite, erro da Shopee, rede) que uma leitura pode repetir. */
  retryable?: boolean;
  retryAfterMs?: number | null;
  /** Status HTTP da recusa, só para o log: ajuda a separar limite, erro da Shopee e recusa. */
  httpStatus?: number;
};

export class ShopeeApiError extends Error {
  readonly authorization: boolean;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly httpStatus: number | undefined;

  constructor(
    public readonly reason: 'configuration' | 'unavailable' | 'rejected' | 'response',
    details: ShopeeApiErrorDetails = {},
  ) {
    super(
      {
        configuration: 'A conexão com a Shopee ainda não está disponível.',
        unavailable: 'Não foi possível falar com a Shopee. Tente novamente mais tarde.',
        rejected: 'A Shopee não aceitou a solicitação. Confira a autorização da loja.',
        response: 'A resposta da Shopee não pôde ser confirmada.',
      }[reason],
    );
    this.name = 'ShopeeApiError';
    this.authorization = details.authorization ?? false;
    this.retryable = details.retryable ?? false;
    this.retryAfterMs = details.retryAfterMs ?? null;
    this.httpStatus = details.httpStatus;
  }
}

/**
 * Liga cada acesso entregue por `readShopeeAccess` a quem sabe encerrá-lo. Quando qualquer chamada
 * da API recebe "token recusado", a conexão passa a pedir reconexão sem que cada tela ou worker
 * precise lembrar disso. Um acesso montado à mão (testes, cópias) apenas não tem dono.
 */
const issuedAccess = new WeakMap<object, () => Promise<void>>();

export function trackShopeeAccess<T extends object>(access: T, onLost: () => Promise<void>) {
  issuedAccess.set(access, onLost);
  return access;
}

/** Nunca troca o erro da chamada original: ele é o que importa para quem chamou. */
export async function reportShopeeAuthorizationLost(access: object) {
  const handler = issuedAccess.get(access);
  if (!handler) return;
  issuedAccess.delete(access);
  try {
    await handler();
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`[shopee] não foi possível marcar a conexão para reconectar (${kind})`);
  }
}

/** Erro de rede: só o tempo limite estourado não se repete, pra não prender a tela por minutos. */
export function shopeeNetworkError(error: unknown) {
  if (error instanceof ShopeeApiError) return error;
  const timedOut = error instanceof Error && error.name === 'TimeoutError';
  return new ShopeeApiError('unavailable', { retryable: !timedOut });
}

/** Erro que veio no corpo de uma resposta da Shopee (o campo `error`). */
export function shopeeBodyError(code: string) {
  return new ShopeeApiError('rejected', { authorization: isShopeeAuthorizationError(code) });
}

/**
 * Classifica uma resposta HTTP de erro. 429 e 5xx são passageiros; nos demais, lê o `error` do
 * corpo (com teto de bytes e o mesmo prazo da chamada) só para saber se foi o token, sem nunca
 * guardar a mensagem.
 */
export async function shopeeFailedResponse(response: Response, signal?: AbortSignal) {
  if (response.status >= 500 || response.status === 429) {
    await response.body?.cancel().catch(() => {});
    return new ShopeeApiError('unavailable', {
      retryable: true,
      retryAfterMs: parseRetryAfter(response.headers.get('Retry-After')),
      httpStatus: response.status,
    });
  }
  let code: unknown;
  try {
    const body = await readShopeeJson(response, 64_000, signal);
    if (typeof body === 'object' && body !== null && 'error' in body) code = body.error;
  } catch {
    // Corpo vazio, quebrado ou lento demais: continua sendo uma recusa, só não dá pra saber o motivo.
  }
  return new ShopeeApiError('rejected', {
    authorization: response.status === 401 || isShopeeAuthorizationError(code),
    httpStatus: response.status,
  });
}

/**
 * Lê o JSON da Shopee contando bytes enquanto chegam. `response.text()` e `response.json()`
 * guardavam a resposta inteira antes de qualquer conferência de tamanho: o tempo tinha teto, a
 * memória não. O prazo da chamada também vale pro corpo: cabeçalhos rápidos seguidos de um corpo
 * que nunca termina prendiam a leitura. Prazo estourado é indisponibilidade; o resto (grande
 * demais, texto quebrado) vira resposta inválida.
 */
export async function readShopeeJson(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<unknown> {
  try {
    const bytes = await readLimitedBody(response, maxBytes, signal);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ShopeeApiError(signal?.aborted ? 'unavailable' : 'response');
  }
}

/** Preparado para produção. Não faz tentativas automáticas: códigos e refresh tokens são únicos. */
export async function requestShopeeTokens(
  input:
    | { kind: 'authorize'; code: string; shopId: number }
    | { kind: 'refresh'; refreshToken: string; shopId: number },
  fetcher: typeof fetch = fetch,
  configuration?: ShopeeConfiguration,
) {
  const config = configuration ?? getShopeeConfiguration();
  if (!config) {
    throw new ShopeeApiError('configuration');
  }

  if (
    !Number.isSafeInteger(input.shopId) ||
    input.shopId <= 0 ||
    !(input.kind === 'authorize' ? input.code : input.refreshToken)
  ) {
    throw new ShopeeApiError('rejected');
  }

  const path =
    input.kind === 'authorize' ? '/api/v2/auth/token/get' : '/api/v2/auth/access_token/get';
  const timestamp = Math.floor(Date.now() / 1000);
  const url = new URL(path, shopeeApiOrigin(config));
  url.search = new URLSearchParams({
    partner_id: String(config.SHOPEE_PARTNER_ID),
    timestamp: String(timestamp),
    sign: signShopeeRequest(config.SHOPEE_PARTNER_ID, path, timestamp, config.SHOPEE_PARTNER_KEY),
  }).toString();
  let response: Response;
  const signal = AbortSignal.timeout(10_000);
  try {
    response = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partner_id: config.SHOPEE_PARTNER_ID,
        shop_id: input.shopId,
        ...(input.kind === 'authorize'
          ? { code: input.code }
          : { refresh_token: input.refreshToken }),
      }),
      signal,
      cache: 'no-store',
      redirect: 'error',
    });
  } catch (error) {
    throw shopeeNetworkError(error);
  }
  if (!response.ok) throw await shopeeFailedResponse(response, signal);
  // Tokens cabem em poucos KB.
  const body = await readShopeeJson(response, 64_000, signal);
  if (
    typeof body !== 'object' ||
    body === null ||
    !('error' in body) ||
    typeof body.error !== 'string'
  ) {
    throw new ShopeeApiError('response');
  }
  if (body.error) throw shopeeBodyError(body.error);
  const parsed = tokenResponse.safeParse(body);
  if (!parsed.success) {
    throw new ShopeeApiError('response');
  }

  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token,
    expiresAt: new Date(Date.now() + parsed.data.expire_in * 1000),
  };
}
