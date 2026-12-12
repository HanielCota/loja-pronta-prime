import { z } from 'zod';

const count = z.number().int().min(0).max(1000);
const id = z.string().min(1).max(128);
const httpsOrLocalUrl = z
  .string()
  .max(2048)
  .refine((value) => URL.canParse(value) && /^https?:$/.test(new URL(value).protocol));

const shopeeFailure = z.enum([
  'denied',
  'expired',
  'shop_in_other_account',
  'not_brazil',
  'seller_registration',
  'shop_banned',
  'error',
]);

/** Os avisos que a Loja Pronta entende (contrato, seção 3). Outros tipos são aceitos e ignorados. */
const eventData = {
  'account.created': z.object({ organizationId: id }),
  // A linked account stays pending until its owner signs in; the ID arrives in account.confirmed.
  'account.linked': z.object({ organizationId: id.nullable(), via: z.enum(['email', 'cpf']) }),
  'account.confirmed': z.object({ organizationId: id, confirmedAt: z.string().max(40) }),
  'account.needs_support': z.object({
    reason: z.string().max(100),
    supportTicketId: id.nullable(),
  }),
  'store.connected': z.object({
    connectionId: z.uuid(),
    storeId: id,
    shopId: z.union([id, z.number().int().nonnegative()]).transform(String),
    shopName: z.string().max(200),
    shopUrl: httpsOrLocalUrl,
  }),
  'store.connection_failed': z.object({ connectionId: z.uuid(), reason: shopeeFailure }),
  'setup.product_published': z.object({
    setupId: z.uuid(),
    productId: id,
    listingId: id.nullish(),
    listingUrl: httpsOrLocalUrl.nullish(),
    published: count,
    total: count,
  }),
  'setup.product_failed': z.object({
    setupId: z.uuid(),
    productId: id,
    code: z.string().max(100),
    published: count.optional(),
    failed: count.optional(),
    total: count.optional(),
  }),
  'setup.completed': z.object({
    setupId: z.uuid(),
    published: count,
    failed: count,
    skipped: count,
    shopUrl: httpsOrLocalUrl.nullish(),
  }),
  'setup.failed': z.object({
    setupId: z.uuid(),
    code: z.string().max(100),
    failed: count,
    skipped: count,
  }),
} as const;

export type SellBridgeEventType = keyof typeof eventData;

const envelope = z.object({
  id: z.uuid(),
  type: z.string().max(100),
  createdAt: z.string().max(40),
  subject: z.string().min(1).max(128),
  data: z.unknown(),
});

export type SellBridgeEvent = {
  [Type in SellBridgeEventType]: {
    id: string;
    type: Type;
    subject: string;
    data: z.infer<(typeof eventData)[Type]>;
  };
}[SellBridgeEventType];

export type ParsedEvent =
  | { kind: 'known'; event: SellBridgeEvent }
  | { kind: 'unknown'; id: string; type: string }
  | {
      kind: 'invalid';
      /** Tipo do aviso, quando o envelope dava pra ler. */
      type: string | null;
      /** Aluna do aviso, quando o envelope dava pra ler. */
      subject: string | null;
      /** Só os nomes dos campos que não bateram com o contrato; nunca os valores (podem ter dados dela). */
      fields: string[];
    };

const MAX_FIELDS = 5;

function fieldsOf(issues: readonly { path: readonly PropertyKey[] }[], prefix: string) {
  const paths = issues.map((issue) =>
    [prefix, ...issue.path.map(String)].filter((part) => part !== '').join('.'),
  );
  return [...new Set(paths.map((path) => path || 'corpo'))].slice(0, MAX_FIELDS);
}

function isKnownType(type: string): type is SellBridgeEventType {
  return Object.hasOwn(eventData, type);
}

export function parseSellBridgeEvent(body: unknown, headerEventId: string): ParsedEvent {
  const parsed = envelope.safeParse(body);
  if (parsed.success === false) {
    return {
      kind: 'invalid',
      type: null,
      subject: null,
      fields: fieldsOf(parsed.error.issues, ''),
    };
  }
  const { type, subject } = parsed.data;
  if (parsed.data.id !== headerEventId) return { kind: 'invalid', type, subject, fields: ['id'] };
  if (isKnownType(type) === false) return { kind: 'unknown', id: parsed.data.id, type };
  const data = eventData[type].safeParse(parsed.data.data);
  if (data.success === false) {
    return { kind: 'invalid', type, subject, fields: fieldsOf(data.error.issues, 'data') };
  }
  return {
    kind: 'known',
    event: {
      id: parsed.data.id,
      type,
      subject: parsed.data.subject,
      data: data.data,
    } as SellBridgeEvent,
  };
}

const safeEventField = (text: string) => text.replace(/[^\w.-]/g, '').slice(0, 40);

/**
 * Código que vai para /admin/erros quando um aviso é recusado: o tipo e os campos que não bateram,
 * como `invalid_event:store.connected:data.shopUrl:data.shopId`. Diz à equipe o que o SellBridge
 * mudou sem gravar nenhum valor do aviso.
 */
export function refusedEventCode(input: { type: string | null; fields: readonly string[] }) {
  const type = input.type === null ? 'sem_tipo' : safeEventField(input.type) || 'sem_tipo';
  const fields = input.fields.map(safeEventField).filter((field) => field !== '');
  return ['invalid_event', type, ...fields].join(':');
}
