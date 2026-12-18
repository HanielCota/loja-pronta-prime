'use server';

import { redirect } from 'next/navigation';
import { requireProductAction } from '@/features/products/server/access';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { hasEmoji } from '@/lib/text';
import { readStoreSetupPrice, storeSetupText, type SetupState } from '../store-setup-fields';
import { findLojaProntaPurchase } from './loja-pronta-bridge';
import { suggestSetupCopy } from './setup-copy';
import { loadStoreSetup, sendStoreSetup } from './store-setup';

type SetupVersion = { selection: number; brand: number | undefined; nonce: string };

export async function editStoreSetup(
  version: SetupVersion,
  state: SetupState,
  form: FormData,
): Promise<SetupState> {
  return runAsStudent('editStoreSetup', () => updateStoreSetup(version, state, form));
}

async function updateStoreSetup(
  version: SetupVersion,
  state: SetupState,
  form: FormData,
): Promise<SetupState> {
  const { userId, session } = await requireProductAction('loja-pronta');
  const value = (field: string) => String(form.get(field) ?? '');
  const fields = Array.from({ length: 5 }, (_, index) => ({
    title: value(`title-${index}`).slice(0, 60),
    description: value(`description-${index}`).slice(0, 5000),
    price: value(`price-${index}`).slice(0, 15),
  }));
  const revision = state.revision + 1;
  const error = (message: string) => ({ fields, revision, error: true, message });
  if (!(await findLojaProntaPurchase(userId, session.session.id))) {
    return error('Entre com sua conta da Loja Pronta para enviar este plano.');
  }
  if (!(await consumeAttempt('sellBridgeEntryPerUser', userId))) {
    return error('Espere um minuto e tente novamente.');
  }
  const draft = await loadStoreSetup(userId).catch(() => null);
  if (
    !draft ||
    draft.selection.version !== version.selection ||
    draft.brand.updatedAt?.getTime() !== version.brand
  ) {
    return error('A seleção ou a marca mudou. Abra a revisão novamente para conferir os dados.');
  }
  if (form.get('intent') === 'suggest') {
    const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
    if (!apiKey)
      return error('As sugestões estão indisponíveis. Você pode escrever os textos aqui.');
    try {
      const texts = await suggestSetupCopy(
        { name: draft.name, description: draft.description },
        draft.products.map(({ title, description }) => ({ title, description: description ?? '' })),
        apiKey,
      );
      return {
        fields: fields.map((field, index) => ({ ...field, ...texts[index] })),
        revision,
        message: 'Sugestões prontas. Confira os dados de cada anúncio antes de continuar.',
      };
    } catch {
      return error('Não foi possível gerar sugestões agora. Revise os textos ou tente novamente.');
    }
  }
  const products = draft.products.flatMap(({ id }, index) => {
    const field = fields[index];
    if (!field) return [];
    const text = storeSetupText.safeParse(field);
    const priceCents = readStoreSetupPrice(field.price);
    return text.success && priceCents !== null ? [{ productId: id, ...text.data, priceCents }] : [];
  });
  if (fields.some((field) => hasEmoji(field.description))) {
    return error('Tire os emojis da descrição dos anúncios. O SellBridge não aceita emoji ali.');
  }
  if (products.length !== 5) {
    return error('Confira o título, a descrição e o preço em reais dos cinco anúncios.');
  }
  const destination = await sendStoreSetup(userId, draft, products, version.nonce).catch(
    () => null,
  );
  if (!destination) {
    return error(
      'Não foi possível enviar o plano ao SellBridge. Confira os dados e tente novamente.',
    );
  }
  redirect(destination);
}
