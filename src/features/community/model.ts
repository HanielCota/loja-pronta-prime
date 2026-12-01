export const COMMUNITY_PATH = '/comunidades';
export const COMMUNITY_TITLE = 'Comunidades';
export const COMMUNITY_POST_MAX_LENGTH = 2000;

export type CommunityPostState = {
  submissionId: string;
  body?: string;
  error?: string;
  fieldInvalid?: boolean;
  published?: boolean;
};
