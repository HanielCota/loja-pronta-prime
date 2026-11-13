import { cleanTypedText, hasControlCharacters } from '@/lib/text';

export const HOTMART_TOKEN_MAX_LENGTH = 500;

type SettingsInput = { token: string; secondaryToken: string; sllCode: string; storeCode: string };
type SettingsParseResult = { ok: true; value: SettingsInput } | { ok: false; message: string };

/** Cada código libera um produto: dois códigos iguais deixariam um acesso sem configuração. */
export function parseHotmartSettings(form: FormData): SettingsParseResult {
  const token = form.get('token');
  const secondaryToken = form.get('secondaryToken') ?? '';
  const sllCode = form.get('sllCode');
  const storeCode = form.get('storeCode');
  if (
    typeof token !== 'string' ||
    typeof secondaryToken !== 'string' ||
    typeof sllCode !== 'string' ||
    typeof storeCode !== 'string'
  ) {
    return { ok: false, message: 'Confira os campos.' };
  }
  // Código colado da Hotmart pode trazer zero-width ou espaço inquebrável: guardado assim, nunca
  // casaria com o ucode do aviso e toda compra ficaria "Produto sem acesso configurado".
  const value = {
    token: token.trim(),
    secondaryToken: secondaryToken.trim(),
    sllCode: cleanTypedText(sllCode),
    storeCode: cleanTypedText(storeCode),
  };
  if (
    !value.sllCode ||
    !value.storeCode ||
    value.sllCode.length > 150 ||
    value.storeCode.length > 150
  ) {
    return { ok: false, message: 'Informe os códigos dos dois produtos.' };
  }
  if (value.sllCode === value.storeCode) {
    return {
      ok: false,
      message:
        'Use um código diferente para cada produto. Confira os códigos do SLL e da Loja Pronta na Hotmart.',
    };
  }
  if (
    [value.token, value.secondaryToken].some(
      (candidate) =>
        candidate &&
        (candidate.length < 8 ||
          candidate.length > HOTMART_TOKEN_MAX_LENGTH ||
          hasControlCharacters(candidate)),
    )
  ) {
    return { ok: false, message: 'O token precisa ter entre 8 e 500 caracteres.' };
  }
  return { ok: true, value };
}
