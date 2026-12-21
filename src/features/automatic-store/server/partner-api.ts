import { z } from 'zod';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';
import { toSafeWebUrl } from '@/lib/urls';
import { parseSellBridgeBridgeConfig } from '@/features/sellbridge/bridge-config';
import type { AutomaticSetupRequest } from '../setup-products';

const REQUEST_TIMEOUT_IN_MS = 10_000;
// A montagem pergunta à Shopee e à IA por até vinte produtos antes de responder.
const SETUP_REQUEST_TIMEOUT_IN_MS = 30_000;
const MAX_RESPONSE_BYTES = 256 * 1024;

/** Falha numa chamada ao SellBridge, com o `code` estável do problem+json quando ele veio. */
export class PartnerApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number | null,
    /** Os campos recusados (`issues[].path`), só para o log: dizem o que corrigir. */
    readonly fields: readonly string[] = [],
  ) {
    super(`SellBridge partner call failed with ${code} (${status ?? 'no status'}).`);
    this.name = 'PartnerApiError';
  }

  /**
   * Rede, 5xx ou limite: vale tentar de novo mais tarde com a mesma chave. Um 2xx com resposta
   * ilegível também: o SellBridge pode ter aceitado o pedido, então o resultado é incerto e só a
   * repetição com a mesma chave (e o mesmo corpo) diz o que aconteceu, sem pedido duplicado.
   */
  get retryable() {
    if (this.status === null || this.status === 429 || this.status >= 500) return true;
    return this.status >= 200 && this.status < 300;
  }
}

export type PartnerFetch = (url: string, init: RequestInit) => Promise<Response>;

type PartnerOptions = { fetcher?: PartnerFetch; origin?: string; key?: string };

function partnerSettings(options: PartnerOptions) {
  const bridge = parseSellBridgeBridgeConfig(
    process.env.SELLBRIDGE_BRIDGE_SECRET,
    process.env.SELLBRIDGE_BRIDGE_ORIGIN,
  );
  const origin = options.origin ?? (bridge.ok ? bridge.origin : undefined);
  const key = options.key ?? process.env.SELLBRIDGE_DEV_API_KEY;
  if (origin === undefined || key === undefined || key.startsWith('sb_dev_') === false) {
    throw new PartnerApiError('not_configured', null);
  }
  return { origin, key };
}

const problemSchema = z
  .object({
    code: z.string().max(100),
    issues: z
      .array(z.object({ path: z.string().max(200) }).loose())
      .max(50)
      .optional()
      .catch(undefined),
  })
  .loose();

async function partnerRequest<T>(
  method: 'GET' | 'POST' | 'PUT',
  path: `/${string}`,
  schema: z.ZodType<T>,
  options: PartnerOptions & { body?: unknown; idempotencyKey?: string; timeoutInMs?: number },
): Promise<{ status: number; data: T }> {
  const { origin, key } = partnerSettings(options);
  const fetcher = options.fetcher ?? fetch;
  const url = new URL(`/api/dev/v1${path}`, origin);
  let response: Response;
  try {
    response = await fetcher(url.href, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.idempotencyKey === undefined
          ? {}
          : { 'Idempotency-Key': options.idempotencyKey }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutInMs ?? REQUEST_TIMEOUT_IN_MS),
    });
  } catch {
    throw new PartnerApiError('unavailable', null);
  }

  let json: unknown = null;
  try {
    const bytes = await readLimitedBody(response, MAX_RESPONSE_BYTES);
    json = bytes.length === 0 ? null : JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    // O parceiro pode ter aceitado o pedido antes de a conexão cair durante a leitura.
    if (
      response.ok &&
      !(error instanceof SyntaxError || error instanceof RequestBodyTooLargeError)
    ) {
      throw new PartnerApiError('unavailable', null);
    }
    json = null;
  }

  if (response.status === 200 || response.status === 201) {
    const parsed = z.object({ data: schema }).safeParse(json);
    if (parsed.success === false) throw new PartnerApiError('invalid_response', response.status);
    return { status: response.status, data: parsed.data.data };
  }

  const problem = problemSchema.safeParse(json);
  throw new PartnerApiError(
    problem.success ? problem.data.code : `http_${response.status}`,
    response.status,
    problem.success ? (problem.data.issues?.map((issue) => issue.path) ?? []) : [],
  );
}

/**
 * Endereço que vira link na tela (loja na Shopee, termos): só https e sem usuário ou senha.
 * `z.url()` sozinho aceita `javascript:` e `data:`.
 */
const webLink = z
  .string()
  .max(2048)
  .refine((value) => toSafeWebUrl(value)?.startsWith('https://') === true);

/** O link da loja é um extra: um endereço que não serve some, e o resto da resposta vale. */
const shopLink = webLink.nullable().optional().catch(null);

const outcomeSchema = z.enum(['created', 'linked_by_email', 'linked_by_cpf', 'needs_support']);
const accountAnswer = z.object({
  outcome: outcomeSchema,
  organizationId: z.string().max(128).nullable(),
  supportTicketId: z.string().max(128).nullable().optional(),
  ownerConfirmed: z.boolean().optional(),
});

/** 409 enquanto a conta ligada não foi confirmada pela dona (entrar uma vez no SellBridge). */
export const OWNER_CONFIRMATION_REQUIRED = 'owner_confirmation_required';

export type AccountRequest = {
  subject: string;
  email: string;
  name: string;
  cpf?: string;
  purchase: { transaction: string; productUcode: string; purchasedAt: string };
};

export async function createPartnerAccount(
  request: AccountRequest,
  options: PartnerOptions & { requestKey?: string } = {},
) {
  const { data } = await partnerRequest('POST', '/accounts', accountAnswer, {
    ...options,
    body: request,
    idempotencyKey: options.requestKey ?? `account:${request.subject}`,
  });
  return data;
}

const accountState = accountAnswer.extend({
  termsVersion: z.string().max(40).nullable().optional(),
  publishAuthorizedAt: z.string().max(40).nullable().optional(),
  shopeeStore: z
    .object({
      storeId: z.string().max(128),
      shopId: z.union([z.string().max(128), z.number()]).transform(String),
      shopUrl: shopLink,
    })
    .nullable()
    .optional(),
});

export async function readPartnerAccount(subject: string, options: PartnerOptions = {}) {
  const { data } = await partnerRequest(
    'GET',
    `/accounts/${encodeURIComponent(subject)}`,
    accountState,
    options,
  );
  return data;
}

const termsSchema = z.object({ version: z.string().min(1).max(40), url: webLink });

export async function readCurrentTerms(options: PartnerOptions = {}) {
  const { data } = await partnerRequest('GET', '/terms/current', termsSchema, options);
  return data;
}

export type ConsentRequest = {
  termsVersion: string;
  publishAuthorization: {
    text: string;
    textVersion: string;
    acceptedAt: string;
    ip: string | null;
    userAgent: string | null;
  };
};

export async function recordPartnerConsents(
  subject: string,
  request: ConsentRequest,
  options: PartnerOptions = {},
) {
  const { data } = await partnerRequest(
    'POST',
    `/accounts/${encodeURIComponent(subject)}/consents`,
    z.object({ termsVersion: z.string(), publishAuthorizedAt: z.iso.datetime() }),
    // O SellBridge preserva a primeira autorização. Novas tentativas mudam data, IP ou aparelho.
    { ...options, body: request },
  );
  return data;
}

const connectionAnswer = z.union([
  z.object({
    status: z.literal('already_connected'),
    storeId: z.string().max(128),
    shopUrl: shopLink,
  }),
  z.object({
    connectionId: z.uuid(),
    authorizationUrl: z.url(),
    expiresAt: z.string().max(40),
  }),
]);

export async function startShopeeConnection(
  subject: string,
  returnUrl: string,
  options: PartnerOptions = {},
) {
  const { data } = await partnerRequest('POST', '/shopee-connections', connectionAnswer, {
    ...options,
    body: { subject, returnUrl },
  });
  return data;
}

const setupAnswer = z.object({
  setupId: z.uuid(),
  status: z.string().max(40),
  products: z.array(
    z.object({
      productId: z.string().max(128),
      status: z.enum(['queued', 'skipped']),
      code: z.string().max(100).nullable().optional(),
    }),
  ),
});

export async function createAutomaticSetup(
  request: AutomaticSetupRequest,
  idempotencyKey: string,
  options: PartnerOptions = {},
) {
  const { data } = await partnerRequest('POST', '/store-setups', setupAnswer, {
    ...options,
    body: request,
    idempotencyKey,
    timeoutInMs: SETUP_REQUEST_TIMEOUT_IN_MS,
  });
  return data;
}

/** Caminho que recebe os avisos assinados do SellBridge nesta aplicação. */
export const SELLBRIDGE_EVENTS_PATH = '/api/sellbridge/events';

/**
 * Endereço dos avisos a partir do endereço público da aplicação. Em produção só HTTPS, para a
 * chave de assinatura não viajar nem os avisos chegarem sem criptografia.
 */
export function sellBridgeEventsUrl(appUrl: string, production: boolean) {
  if (URL.canParse(appUrl) === false) {
    throw new Error(`The application address is not a valid URL: ${appUrl}`);
  }
  const url = new URL(SELLBRIDGE_EVENTS_PATH, appUrl);
  if (production && url.protocol !== 'https:') {
    throw new Error(`The events address must use HTTPS in production: ${url.origin}`);
  }
  return url.href;
}

const webhookEndpointAnswer = z.object({
  url: z.string().max(2048),
  secret: z.string().max(200).nullable(),
  createdAt: z.string().max(40),
});

/**
 * Cadastra (ou troca) o endereço dos avisos. A chave de assinatura só volta na criação ou com
 * `rotate`: nos outros casos vem null e a chave já guardada continua valendo.
 */
export async function registerWebhookEndpoint(
  url: string,
  rotate: boolean,
  options: PartnerOptions = {},
) {
  const { data } = await partnerRequest('PUT', '/webhook-endpoint', webhookEndpointAnswer, {
    ...options,
    body: { url, rotate },
  });
  return data;
}
