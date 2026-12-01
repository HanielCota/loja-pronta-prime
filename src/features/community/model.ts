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
export const COMMUNITY_POST_MAX_LENGTH = 2000;
export const COMMUNITY_COMMENT_MAX_LENGTH = 1000;
/** Comentários visíveis em cada publicação antes de “Ver todos”. */
export const COMMUNITY_COMMENT_PREVIEW = 3;

export type CommunityPostState = {
  submissionId: string;
  body?: string;
  error?: string;
  fieldInvalid?: boolean;
  published?: boolean;
};

export type CommunityCommentState = {
  submissionId: string;
  body?: string;
  error?: string;
  fieldInvalid?: boolean;
  published?: boolean;
};

/** “1 curtida”, “3 comentários”: a contagem com a palavra no singular ou no plural. */
export function countLabel(count: number, singular: string, plural: string) {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? singular : plural}`;
}
