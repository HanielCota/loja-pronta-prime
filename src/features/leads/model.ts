import { z } from 'zod';
import { parseWhatsapp } from '@/features/loja-pronta/whatsapp';
import {
  getParam,
  normalizeSearchTerm,
  parsePageNumber,
  type SearchParams,
} from '@/lib/search-params';

export const LEAD_STAGES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'] as const;
export const LEAD_PRODUCTS = ['undecided', 'loja-pronta', 'sll', 'both'] as const;
type LeadStage = (typeof LEAD_STAGES)[number];
type LeadProduct = (typeof LEAD_PRODUCTS)[number];
export const CLOSED_LEAD_STAGES: readonly LeadStage[] = ['won', 'lost'];

export const stageLabels: Record<(typeof LEAD_STAGES)[number], string> = {
  new: 'Novo',
  contacted: 'Em contato',
  qualified: 'Interessado',
  proposal: 'Oferta enviada',
  won: 'Venda concluída',
  lost: 'Sem interesse',
};
export const interestLabels: Record<(typeof LEAD_PRODUCTS)[number], string> = {
  undecided: 'Ainda não sabe',
  'loja-pronta': 'Loja Pronta',
  sll: 'Curso SLL',
  both: 'Os dois',
};

/**
 * Faixa aceita pro próximo contato. "0000-01-01" passava pela conferência do JavaScript mas o
 * Postgres recusa o ano zero: a gravação falhava com erro genérico e, na importação, derrubava a
 * planilha inteira. Comparar texto funciona porque o formato é sempre AAAA-MM-DD.
 */
export const NEXT_CONTACT_MIN = '2000-01-01';
export const NEXT_CONTACT_MAX = '2100-12-31';

export const leadSchema = z
  .object({
    name: z.string().trim().min(2, 'Escreva o nome com pelo menos 2 letras.').max(120),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .refine((value) => !value || z.email().safeParse(value).success, 'Confira o email.'),
    phone: z
      .string()
      .trim()
      .max(40)
      .refine(
        (value) => !value || Boolean(parseWhatsapp(value)),
        'Use um celular brasileiro com DDD.',
      )
      .transform((value) => (value ? parseWhatsapp(value)! : '')),
    stage: z.enum(LEAD_STAGES),
    product: z.enum(LEAD_PRODUCTS),
    source: z.string().trim().min(1, 'Informe de onde veio o contato.').max(100),
    ownerId: z.string().max(100),
    nextContact: z
      .string()
      .refine(
        (value) =>
          !value ||
          (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
            value >= NEXT_CONTACT_MIN &&
            value <= NEXT_CONTACT_MAX &&
            !Number.isNaN(Date.parse(value)) &&
            new Date(value).toISOString().slice(0, 10) === value),
        'Escolha uma data válida.',
      ),
    tags: z.string().trim().max(250),
    lostReason: z.string().trim().max(500),
  })
  .superRefine((value, ctx) => {
    if (!value.email && !value.phone) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Informe um email ou WhatsApp para poder retomar o contato.',
      });
    }

    if (value.stage === 'lost' && !value.lostReason) {
      ctx.addIssue({
        code: 'custom',
        path: ['lostReason'],
        message: 'Conte por que o contato não seguiu.',
      });
    }
  });

export type LeadInput = z.infer<typeof leadSchema>;
export type LeadValues = Record<keyof LeadInput, string>;
export const EMPTY_LEAD: LeadValues = {
  name: '',
  email: '',
  phone: '',
  stage: 'new',
  product: 'undecided',
  source: 'Cadastro manual',
  ownerId: '',
  nextContact: '',
  tags: '',
  lostReason: '',
};
export const LEAD_FIELDS = Object.keys(EMPTY_LEAD) as (keyof LeadInput)[];

const leadIdSchema = z.uuid();

/**
 * O ID do contato que veio de um formulário: os contatos nascem com `crypto.randomUUID()`. Qualquer
 * outro formato (inclusive `/` ou `?`) é descartado antes de ir ao banco ou a um endereço.
 */
export function parseLeadId(value: FormDataEntryValue | null): string | null {
  const parsed = leadIdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const brazilianDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Follow the Brazilian business day even when UTC has already advanced to tomorrow. */
export function todayInBrazil(now = new Date()): string {
  return brazilianDate.format(now);
}

export function leadTags(value: string): string[] {
  return [
    ...new Set(
      value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

export function isLeadClosed(stage: LeadStage): boolean {
  return CLOSED_LEAD_STAGES.includes(stage);
}

/** Encerrar uma conversa também encerra seu lembrete, sem manter um retorno já resolvido. */
export function leadRecord(input: LeadInput) {
  return {
    ...input,
    email: input.email || null,
    phone: input.phone || null,
    ownerId: input.ownerId || null,
    nextContact: isLeadClosed(input.stage) ? null : input.nextContact || null,
    tags: leadTags(input.tags),
    lostReason: input.stage === 'lost' ? input.lostReason : null,
  };
}

export type LeadFilters = {
  q: string;
  stage: LeadStage | '';
  product: LeadProduct | '';
  source: string;
  owner: string;
  due: boolean;
  archived: boolean;
  page: number;
};
export function parseLeadFilters(params: URLSearchParams | SearchParams): LeadFilters {
  const get = (name: string) =>
    params instanceof URLSearchParams ? (params.get(name) ?? undefined) : getParam(params[name]);
  const exactMatch = (name: string) =>
    (get(name) ?? '').replaceAll('\0', '').slice(0, 100).toWellFormed();
  const stage = get('etapa');
  const product = get('produto');
  return {
    q: normalizeSearchTerm(get('q'), 120),
    stage: LEAD_STAGES.find((value) => value === stage) ?? '',
    product: LEAD_PRODUCTS.find((value) => value === product) ?? '',
    source: exactMatch('origem'),
    owner: exactMatch('responsavel'),
    due: get('retornos') === 'hoje',
    archived: get('arquivados') === 'sim',
    page: parsePageNumber(get('pagina')),
  };
}

/** Só os filtros conhecidos e já normalizados seguem nos links de página e de exportação. */
export function leadFilterParams(filters: LeadFilters): URLSearchParams {
  const params = new URLSearchParams();
  const entries = {
    q: filters.q,
    etapa: filters.stage,
    produto: filters.product,
    origem: filters.source,
    responsavel: filters.owner,
    retornos: filters.due ? 'hoje' : '',
    arquivados: filters.archived ? 'sim' : '',
  };
  for (const [key, value] of Object.entries(entries)) {
    if (value) {
      params.set(key, value);
    }
  }

  return params;
}
