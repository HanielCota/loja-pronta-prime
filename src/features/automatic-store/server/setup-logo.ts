import sharp from 'sharp';

/**
 * O SellBridge recebe o logo dentro do pedido da loja automática, em base64 de até 32.768
 * caracteres (24.576 bytes de imagem), e o sobe na Shopee junto com o nome e o texto da loja.
 */
export const SETUP_LOGO_MAX_BYTES = 24_576;

// Do maior pro menor: a primeira versão que cabe no limite vai. O logo da Shopee aparece pequeno,
// então 320px ainda fica nítido.
const ATTEMPTS = [
  { size: 512, quality: 85 },
  { size: 512, quality: 70 },
  { size: 400, quality: 70 },
  { size: 320, quality: 65 },
  { size: 256, quality: 60 },
] as const;

export type SetupLogo = { mime: 'image/jpeg'; base64: string };

/**
 * Transforma o PNG do estúdio num JPEG quadrado de fundo branco (a Shopee mostra o logo num
 * círculo) que cabe no pedido. `null` quando a imagem não é um PNG válido ou não cabe: a loja sai
 * sem logo, mas sai.
 */
export async function encodeSetupLogo(png: Uint8Array): Promise<SetupLogo | null> {
  try {
    const metadata = await sharp(png, {
      limitInputPixels: 40_000_000,
      failOn: 'warning',
    }).metadata();
    if (metadata.format !== 'png' || (metadata.pages ?? 1) !== 1) return null;
    for (const attempt of ATTEMPTS) {
      const bytes = await sharp(png, { limitInputPixels: 40_000_000, failOn: 'warning' })
        .resize(attempt.size, attempt.size, { fit: 'contain', background: '#ffffff' })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: attempt.quality, mozjpeg: true })
        .toBuffer();
      if (bytes.length <= SETUP_LOGO_MAX_BYTES) {
        return { mime: 'image/jpeg', base64: bytes.toString('base64') };
      }
    }
    return null;
  } catch {
    return null;
  }
}
