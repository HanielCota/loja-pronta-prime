export const COMMUNITY_PATH = '/comunidades';
/** O mesmo mural dentro do SLL: a aluna fica com o menu do curso, sem trocar de moldura. */
export const SLL_COMMUNITY_PATH = '/sll/comunidade';
/** E dentro do curso do Zé Mauro, com o menu do curso. */
export const ZE_COMMUNITY_PATH = '/ze-mauro/comunidade';
export const COMMUNITY_PATHS = [COMMUNITY_PATH, SLL_COMMUNITY_PATH, ZE_COMMUNITY_PATH] as const;
export type CommunityPath = (typeof COMMUNITY_PATHS)[number];

/** Para onde voltar depois de uma ação: só os endereços do mural, nunca um valor qualquer. */
export function communityPath(value: unknown): CommunityPath {
  return COMMUNITY_PATHS.find((path) => path === value) ?? COMMUNITY_PATH;
}
export const COMMUNITY_TITLE = 'Comunidades';
/** O mural é privado: cada aluna vê só o que publicou; a equipe vê tudo e responde. */
export const COMMUNITY_INTRO =
  'Publique suas dúvidas e conquistas. Só você e a equipe veem o que você publica e as respostas.';
export const COMMUNITY_POST_MAX_LENGTH = 2000;
export const COMMUNITY_COMMENT_MAX_LENGTH = 1000;
/** Comentários visíveis em cada publicação antes de “Ver todos”. */
export const COMMUNITY_COMMENT_PREVIEW = 3;

export type CommunityPostState = {
  submissionId: string;
  body?: string;
  error?: string;
  fieldInvalid?: boolean;
  /** O erro é da foto escolhida (tamanho ou formato), não do texto. */
  photoInvalid?: boolean;
  published?: boolean;
};

export type CommunityCommentState = {
  submissionId: string;
  body?: string;
  error?: string;
  fieldInvalid?: boolean;
  published?: boolean;
};

/** Um id de linha vindo do endereço (`?antes=`, `?comentarios=`): só números, no limite do banco. */
export function rowParam(value: string | string[] | undefined) {
  const number = typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) : 0;
  return number > 0 && number <= 2_147_483_647 ? number : undefined;
}

/** “1 curtida”, “3 comentários”: a contagem com a palavra no singular ou no plural. */
export function countLabel(count: number, singular: string, plural: string) {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? singular : plural}`;
}

const relativeFormat = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
const shortDateFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Sao_Paulo',
});
const longDateFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});
const yearFormat = new Intl.DateTimeFormat('pt-BR', {
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});

/**
 * A data de uma publicação como nas redes: “agora”, “há 5 minutos”, “ontem”, “há 3 dias”. Depois
 * de uma semana, a data curta (“12 de nov.”), com o ano só quando não é o ano corrente.
 */
export function postedAgo(date: Date, now: Date) {
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));

  if (seconds < 60) return 'agora';
  if (seconds < 3600) return relativeFormat.format(-Math.floor(seconds / 60), 'minute');
  if (seconds < 86_400) return relativeFormat.format(-Math.floor(seconds / 3600), 'hour');
  if (seconds < 7 * 86_400) return relativeFormat.format(-Math.floor(seconds / 86_400), 'day');

  return yearFormat.format(date) === yearFormat.format(now)
    ? shortDateFormat.format(date)
    : longDateFormat.format(date);
}
