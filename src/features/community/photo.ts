/** O mesmo teto da foto de perfil: o formulário cabe no limite de 6 MB das Server Actions. */
export const COMMUNITY_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const COMMUNITY_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
/** O lado maior da foto guardada: nítida no cartão do mural, leve no celular. */
export const COMMUNITY_PHOTO_MAX_SIDE = 1600;

const PHOTO_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const PHOTO_PATH = '/comunidades/foto/';

/** A chave no bucket: montada pelo sistema, com a autora e o id gerado no envio. */
export function communityPhotoKey(authorId: string, photoId: string): string {
  if (!PHOTO_ID.test(photoId)) throw new Error('Id de foto inválido');
  return `community/${authorId.replace(/[^\w-]/g, '')}/${photoId}.webp`;
}

/**
 * O endereço da foto de uma publicação. A rota confere quem pode ver pela publicação; o id da
 * foto vai como versão, então o navegador pode guardar a imagem sem risco de mostrar outra.
 */
export function communityPhotoSrc(postId: number, photoId: string): string {
  if (!Number.isSafeInteger(postId) || postId <= 0 || !PHOTO_ID.test(photoId)) {
    throw new Error('Foto inválida');
  }
  return `${PHOTO_PATH}${postId}?v=${photoId}`;
}
