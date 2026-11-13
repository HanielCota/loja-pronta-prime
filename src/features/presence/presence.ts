/** A visible page reports activity at this interval. */
export const HEARTBEAT_MS = 30_000;

/**
 * The online window allows one skipped write and two missed reports before the account drops off.
 */
export const ONLINE_WINDOW_MS = 120_000;

/**
 * Repeated reports on the same page refresh the timestamp every other heartbeat, reducing index writes.
 */
export const PRESENCE_REFRESH_MS = 55_000;

const MAX_PATH_LENGTH = 200;
const INVALID_PATH_CHARACTER = /[^\w\-/.~%]/;
const LESSON_PATH = /^\/(sll|ze-mauro)\/aula\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i;
const UNKNOWN_PATH = '/';
let lastSeenFormat: Intl.DateTimeFormat | undefined;

/** Keep known route shapes and the lesson ID needed for the administrative label. */
export function normalizePresencePath(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const delimiter = value.search(/[?#]/);
  const path = delimiter === -1 ? value : value.slice(0, delimiter);
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.length > MAX_PATH_LENGTH ||
    INVALID_PATH_CHARACTER.test(path)
  ) {
    return null;
  }

  if (LESSON_PATH.test(path)) {
    return path.replace(/\/$/, '').toLowerCase();
  }

  return knownPagePath(path) ?? UNKNOWN_PATH;
}

export type PresencePlace = {
  /** Null for an unrecognized area. */
  area: string | null;
  page: string;
  /** Used to look up the lesson title. */
  lessonId?: string;
};

const SLL = 'SLL';
const STORE = 'Loja Pronta';
const STATIC_PAGES: ReadonlyMap<string, PresencePlace> = new Map([
  ['/sll', { area: SLL, page: 'Painel' }],
  ['/sll/anuncios', { area: SLL, page: 'Anúncios' }],
  ['/sll/comece-aqui', { area: SLL, page: 'Comece aqui' }],
  ['/sll/comparar-categorias', { area: SLL, page: 'Comparando categorias' }],
  ['/sll/comunidade', { area: SLL, page: 'Comunidade' }],
  ['/sll/cursos', { area: SLL, page: 'Cursos complementares' }],
  ['/sll/cursos/curso', { area: SLL, page: 'Um curso complementar' }],
  ['/sll/metodo', { area: SLL, page: 'Método' }],
  ['/sll/metodo/etapa', { area: SLL, page: 'Uma etapa do Método' }],
  ['/sll/mentoria', { area: SLL, page: 'Mentoria C/ Zé Mauro' }],
  ['/sll/mentoria/video', { area: SLL, page: 'Um vídeo da mentoria' }],
  ['/sll/minhas-lojas', { area: SLL, page: 'Minhas lojas' }],
  ['/sll/minhas-lojas/adicionar', { area: SLL, page: 'Adicionando uma loja' }],
  ['/sll/minhas-lojas/conectar', { area: SLL, page: 'Conectando uma loja' }],
  ['/sll/plano', { area: SLL, page: 'Plano de estudos' }],
  ['/sll/recursos', { area: SLL, page: 'Recursos' }],
  ['/sll/recursos/assistentes', { area: SLL, page: 'Um assistente' }],
  ['/sll/recursos/materiais', { area: SLL, page: 'Materiais' }],
  ['/sll/recursos/ferramenta', { area: SLL, page: 'Uma ferramenta' }],
  ['/loja-pronta', { area: STORE, page: 'Início da loja' }],
  ['/loja-pronta/conversa', { area: STORE, page: 'Conversa inicial' }],
  ['/loja-pronta/entrega', { area: STORE, page: 'Entrega da loja' }],
  ['/loja-pronta/marca', { area: STORE, page: 'Estúdio do logo' }],
  ['/loja-pronta/marca/banners', { area: STORE, page: 'Banners' }],
  ['/loja-pronta/marca/pronta', { area: STORE, page: 'Marca pronta' }],
  ['/loja-pronta/marca/publication', { area: STORE, page: 'Publicando a marca' }],
  ['/loja-pronta/previous-stores', { area: STORE, page: 'Uma loja anterior' }],
  ['/loja-pronta/produtos', { area: STORE, page: 'Produtos' }],
  ['/loja-pronta/produtos/recovered', { area: STORE, page: 'Produtos recuperados' }],
  ['/loja-pronta/shopee', { area: STORE, page: 'Shopee' }],
  ['/comunidades', { area: 'Comunidade', page: 'Comunidade' }],
  ['/perfil', { area: 'Perfil', page: 'Ajustes da conta' }],
  ['/ze-mauro', { area: 'Curso Zé Mauro', page: 'Meu curso' }],
]);

const PAGE_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/^\/sll\/cursos\/[^/]+$/, '/sll/cursos/curso'],
  [/^\/sll\/metodo\/etapa\/[^/]+$/, '/sll/metodo/etapa'],
  [/^\/sll\/mentoria\/[^/]+\/[^/]+$/, '/sll/mentoria/video'],
  [/^\/sll\/recursos\/assistentes\/[^/]+$/, '/sll/recursos/assistentes'],
  [/^\/sll\/recursos\/[^/]+$/, '/sll/recursos/ferramenta'],
  [/^\/loja-pronta\/conversa\/[^/]+$/, '/loja-pronta/conversa'],
  [/^\/loja-pronta\/marca\/[^/]+$/, '/loja-pronta/marca'],
  [
    /^\/loja-pronta\/previous-stores\/[^/]+(?:\/(?:continue|import))?$/,
    '/loja-pronta/previous-stores',
  ],
  [/^\/loja-pronta\/produtos\/recovered\/[^/]+(?:\/publish)?$/, '/loja-pronta/produtos/recovered'],
  [/^\/loja-pronta\/shopee\/conectar$/, '/loja-pronta/shopee'],
];

function knownPagePath(path: string): string | undefined {
  const normalized = path.endsWith('/') ? path.slice(0, -1) : path;
  if (STATIC_PAGES.has(normalized)) {
    return normalized;
  }

  for (const [pattern, storedPath] of PAGE_PATTERNS) {
    if (pattern.test(normalized)) {
      return storedPath;
    }
  }

  return undefined;
}

/** Convert a stored path into a page label and only expose well-formed lesson IDs to SQL. */
export function describePresence(path: string): PresencePlace {
  const lesson = LESSON_PATH.exec(path);
  if (lesson?.[2]) {
    return {
      area: lesson[1]?.toLowerCase() === 'sll' ? 'SLL' : 'Curso Zé Mauro',
      page: 'Assistindo uma aula',
      lessonId: lesson[2].toLowerCase(),
    };
  }

  return (
    STATIC_PAGES.get(knownPagePath(path) ?? UNKNOWN_PATH) ?? {
      area: null,
      page: 'Página não identificada',
    }
  );
}

/** Show a short relative time for recent heartbeats and a local date for older ones. */
export function formatLastSeen(lastSeenAt: Date, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - lastSeenAt.getTime()) / 1000));
  if (!Number.isFinite(seconds)) {
    return 'Horário indisponível';
  }

  if (seconds < 60) {
    return 'Agora';
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `Há ${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `Há ${hours} h`;
  }

  lastSeenFormat ??= new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  });
  return lastSeenFormat.format(lastSeenAt);
}

export function isOnline(lastSeenAt: Date, now: Date): boolean {
  const age = now.getTime() - lastSeenAt.getTime();
  return age >= 0 && age <= ONLINE_WINDOW_MS;
}
