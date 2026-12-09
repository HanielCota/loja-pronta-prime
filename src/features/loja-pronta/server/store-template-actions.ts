'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { readStaffSession, requireStaff } from '@/features/staff/server/staff-guard';
import { parsePageNumber } from '@/lib/search-params';
import { consumeAttempt } from '@/server/auth/rate-limit';
import {
  parseStoreTemplate,
  parseTemplateProductIds,
  STORE_TEMPLATES_PATH,
  storeTemplateValues,
  type StoreTemplateFormState,
} from '../store-templates';
import {
  confirmTemplateProducts,
  createStoreTemplate,
  deleteStoreTemplate,
  getStoreTemplate,
  setStoreTemplateProducts,
  updateStoreTemplate,
} from './store-templates';

const templateId = z.uuid();

/**
 * Cria (sem `id`) ou atualiza (com `id`) a loja e o logo de um modelo. Quem pode é quem faz as
 * entregas: os modelos existem pra poupar o trabalho delas.
 */
export async function saveStoreTemplate(
  _previous: StoreTemplateFormState,
  form: FormData,
): Promise<StoreTemplateFormState> {
  const session = await readStaffSession('stores.deliver');
  if (!session)
    return { saved: false, message: 'Sua sessão terminou. Entre de novo e tente outra vez.' };

  const values = storeTemplateValues(form);
  const parsed = parseStoreTemplate(values);
  if (!parsed.ok)
    return { saved: false, message: 'Confira os campos marcados.', errors: parsed.errors, values };

  const rawId = form.get('id');
  if (rawId) {
    const id = templateId.safeParse(rawId);
    const updated = id.success && (await updateStoreTemplate(id.data, parsed.value));
    if (!updated)
      return { saved: false, message: 'Este modelo não existe mais. Volte à lista.', values };
    revalidatePath(STORE_TEMPLATES_PATH);
    return { saved: true, message: 'Modelo salvo.' };
  }

  const id = await createStoreTemplate(parsed.value, session.user.id);
  if (!id) return { saved: false, message: 'Não consegui salvar agora. Tente de novo.', values };
  revalidatePath(STORE_TEMPLATES_PATH);
  // Depois de criar, a próxima coisa a fazer é escolher os produtos.
  redirect(`${STORE_TEMPLATES_PATH}/${id}/produtos?resultado=criado`);
}

/**
 * Guarda os produtos marcados na tela de escolha. Confere de novo na SellBridge (o fornecedor e
 * cada produto), pra o modelo nunca apontar pra algo que a aluna não consegue escolher.
 */
export async function saveStoreTemplateProducts(form: FormData) {
  const { user } = await requireStaff(STORE_TEMPLATES_PATH, 'stores.deliver');
  const id = templateId.safeParse(form.get('id'));
  if (!id.success) redirect(STORE_TEMPLATES_PATH);
  const productsPath = `${STORE_TEMPLATES_PATH}/${id.data}/produtos`;
  const supplierId = templateId.safeParse(form.get('supplierId'));
  const supplierPage = parsePageNumber(form.get('supplierPage')?.toString());
  const productPage = parsePageNumber(form.get('productPage')?.toString());
  const back = (status: string) => {
    const search = new URLSearchParams({ resultado: status });
    if (supplierId.success) search.set('fornecedor', supplierId.data);
    if (supplierPage > 1) search.set('pagina', String(supplierPage));
    if (productPage > 1) search.set('produtos', String(productPage));
    return `${productsPath}?${search}`;
  };

  // "Anterior" e "Próxima" também enviam o formulário: salvam e continuam na lista.
  const goTo = form.has('ir') ? parsePageNumber(form.get('ir')?.toString()) : null;
  const done = (page: number | null) => {
    if (page === null) return `${STORE_TEMPLATES_PATH}/${id.data}?resultado=produtos`;
    const search = new URLSearchParams({ fornecedor: supplierId.success ? supplierId.data : '' });
    if (supplierPage > 1) search.set('pagina', String(supplierPage));
    if (page > 1) search.set('produtos', String(page));
    return `${productsPath}?${search}`;
  };

  const ids = parseTemplateProductIds(form);
  if (!ids.ok) redirect(back(ids.reason === 'limit' ? 'limite' : 'invalido'));

  if (!ids.ids.length) {
    // Só olhar outro fornecedor (sem marcar nada) não apaga os produtos já guardados.
    const template = await getStoreTemplate(id.data);
    const browsing =
      goTo !== null && (!supplierId.success || template?.supplierId !== supplierId.data);
    if (!browsing) {
      await setStoreTemplateProducts(id.data, null, []);
      revalidatePath(STORE_TEMPLATES_PATH);
    }
    redirect(done(goTo));
  }

  if (!supplierId.success) redirect(back('invalido'));
  if (!(await consumeAttempt('sellBridgePerUser', user.id))) redirect(back('aguarde'));
  const confirmed = await confirmTemplateProducts(supplierPage, supplierId.data, ids.ids);
  if (!confirmed.ok)
    redirect(
      back(
        confirmed.reason === 'sellbridge'
          ? 'sellbridge'
          : confirmed.reason === 'supplier'
            ? 'fornecedor'
            : 'invalido',
      ),
    );

  const saved = await setStoreTemplateProducts(id.data, confirmed.supplier, confirmed.products);
  if (!saved) redirect(STORE_TEMPLATES_PATH);
  revalidatePath(STORE_TEMPLATES_PATH);
  redirect(done(goTo));
}

export async function removeStoreTemplate(form: FormData) {
  await requireStaff(STORE_TEMPLATES_PATH, 'stores.deliver');
  const id = templateId.safeParse(form.get('id'));
  if (id.success) await deleteStoreTemplate(id.data);
  revalidatePath(STORE_TEMPLATES_PATH);
  redirect(`${STORE_TEMPLATES_PATH}?resultado=excluido`);
}
