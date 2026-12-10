/**
 * Regras puras do registro de erros: o que guardar de cada erro e como juntar os repetidos num
 * grupo só. O servidor (`server/record.ts`) usa isto pra gravar; a tela do admin, pra mostrar.
 */

export type ErrorSource = 'server' | 'browser';

/** Onde o erro aconteceu, como o Next conta (`routeType`), mais o navegador. */
export type ErrorKind =
  'render' | 'route' | 'action' | 'proxy' | 'browser' | 'automatic-store' | 'other';

export const ERROR_TEXT_LIMITS = { name: 120, message: 1_000, stack: 8_000, path: 300 } as const;

/** Os grupos sem ocorrência nova há este tempo saem do registro (abertos ou resolvidos). */
export const ERROR_RETENTION_DAYS = 90;

/** Corta textos enormes (uma pilha de mil linhas não ajuda e enche o banco). */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Só o caminho do endereço: a busca (`?token=...`) e o `#` podem ter códigos de acesso e não
 * ajudam a achar o erro.
 */
export function pathOnly(raw: string): string {
  let path = raw.trim();
  try {
    path = new URL(path, 'http://local').pathname;
  } catch {
    path = path.split(/[?#]/, 1)[0] ?? '';
  }
  if (!path.startsWith('/')) path = `/${path}`;
  return clip(path, ERROR_TEXT_LIMITS.path);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_LIKE = /^(\d+|[0-9a-f]{16,}|[A-Za-z0-9_-]{24,})$/;

/**
 * O molde da página (`/sll/aula/[id]`): o mesmo erro em aulas diferentes vira um grupo só. O
 * servidor já sabe o molde; no navegador, os pedaços que parecem código viram `[id]`.
 */
export function routePattern(path: string): string {
  return pathOnly(path)
    .split('/')
    .map((segment) => (UUID.test(segment) || ID_LIKE.test(segment) ? '[id]' : segment))
    .join('/');
}

/**
 * A primeira linha da mensagem, sem números e códigos: "Tempo esgotado após 5012ms" e "após
 * 4980ms" são o mesmo problema.
 */
export function messageSignature(message: string): string {
  const firstLine = message.trim().split('\n', 1)[0] ?? '';
  return firstLine
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .replace(/\d+/g, '#')
    .slice(0, 200);
}

/** O texto que identifica o grupo; o servidor guarda o hash dele. */
export function fingerprintKey(input: {
  source: ErrorSource;
  kind: ErrorKind;
  name: string;
  message: string;
  route: string;
}): string {
  return [input.source, input.kind, input.name, messageSignature(input.message), input.route].join(
    '\u0000',
  );
}

/** Pra onde o Next manda o `routeType`; o que vier de novo cai em "other". */
export function errorKindFor(routeType: string | undefined): ErrorKind {
  switch (routeType) {
    case 'render':
    case 'route':
    case 'action':
    case 'proxy':
      return routeType;
    case 'middleware':
      return 'proxy';
    default:
      return 'other';
  }
}

/**
 * Avisos internos do Next que chegam como "erro" mas são o caminho normal: ir pra outra página,
 * mostrar "não encontrada", trocar pra renderização dinâmica.
 */
const FRAMEWORK_SIGNALS = [
  'NEXT_REDIRECT',
  'NEXT_NOT_FOUND',
  'NEXT_HTTP_ERROR_FALLBACK',
  'DYNAMIC_SERVER_USAGE',
  'BAILOUT_TO_CLIENT_SIDE_RENDERING',
  'NEXT_PRERENDER_INTERRUPTED',
];

export function isFrameworkSignal(error: {
  digest?: string | undefined;
  message?: string | undefined;
}): boolean {
  const marker = `${error.digest ?? ''} ${error.message ?? ''}`;
  return FRAMEWORK_SIGNALS.some((signal) => marker.includes(signal));
}

export type ErrorDetails = {
  name: string;
  message: string;
  stack?: string | undefined;
  digest?: string | undefined;
};

/** Qualquer coisa lançada (`throw "texto"` também) vira nome, mensagem e pilha, já cortados. */
export function describeError(error: unknown): ErrorDetails {
  if (error instanceof Error) {
    const digest = (error as Error & { digest?: unknown }).digest;
    return {
      name: clip(error.name || 'Error', ERROR_TEXT_LIMITS.name),
      message: clip(error.message || 'Sem mensagem', ERROR_TEXT_LIMITS.message),
      stack: error.stack ? clip(error.stack, ERROR_TEXT_LIMITS.stack) : undefined,
      digest: typeof digest === 'string' ? clip(digest, 120) : undefined,
    };
  }
  let message: string;
  try {
    message = typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    message = String(error);
  }
  return {
    name: 'Valor lançado',
    message: clip(message || 'Sem mensagem', ERROR_TEXT_LIMITS.message),
  };
}

export const errorSourceLabels: Readonly<Record<ErrorSource, string>> = {
  server: 'Servidor',
  browser: 'Navegador',
};

export const errorKindLabels: Readonly<Record<ErrorKind, string>> = {
  render: 'Ao abrir a página',
  route: 'Rota da API',
  action: 'Ao salvar ou enviar',
  proxy: 'Na entrada do site',
  browser: 'Na tela, no navegador',
  'automatic-store': 'Loja automática',
  other: 'Outro',
};
