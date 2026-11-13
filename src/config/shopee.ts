/** A Central do Vendedor da Shopee Brasil: onde ela abre e completa a conta de vendedora. */
export const SHOPEE_SELLER_URL = 'https://seller.shopee.com.br/';

/** A Plataforma de Subcontas: onde a loja cria um membro com acesso próprio (sem a senha da loja). */
export const SHOPEE_SUBACCOUNT_URL = 'https://subaccount.shopee.com/';

/** As páginas da Shopee na Loja Pronta. */
export const SHOPEE_PATH = '/loja-pronta/shopee';
export const SHOPEE_CONNECT_PATH = `${SHOPEE_PATH}/conectar`;
export const SHOPEE_CALLBACK_PATH = '/api/shopee/callback';

/** Limite de bytes da imagem de produto antes de decodificar, pra não estourar a memória. */
export const SHOPEE_PRODUCT_IMAGE_MAX_BYTES = 10_000_000;
