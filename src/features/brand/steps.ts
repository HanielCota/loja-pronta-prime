import { storageKeyVersion, versionedSrc } from '@/lib/storage-version';

/**
 * A marca da loja (nome, logo e texto). Sai pronta sozinha ao enviar a conversa (ver
 * server/automatic-brand.ts); a página da marca só mostra.
 */
export const BRAND_PATH = '/loja-pronta/marca';

export type BrandDraft = {
  name: string | null;
  /** A chave da imagem do logo. */
  logoImage: string | null;
  description: string | null;
};

/** Link to the current logo without disclosing its storage directory. */
export function brandLogoSrc(brand: Pick<BrandDraft, 'logoImage'>): string {
  return versionedSrc(
    `${BRAND_PATH}/logo.png`,
    brand.logoImage && storageKeyVersion(brand.logoImage),
  );
}

/** O logo salvo, pra baixar (o mesmo arquivo, como anexo). */
export const LOGO_DOWNLOAD_PATH = `${BRAND_PATH}/logo.png?baixar=1`;
