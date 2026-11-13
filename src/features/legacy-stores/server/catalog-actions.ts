'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/server/db';
import { requireProductAction } from '@/features/products/server/access';
import { recoveredSelectionSchema, catalogReviewSchema } from '../catalog-import';
import {
  importRecoveredProducts,
  reportCatalogWriteFailure,
  saveImportedProductReview,
} from './catalog-data';

const path = '/loja-pronta/produtos/recovered';
export async function importRecoveredCatalog(form: FormData): Promise<void> {
  return runAsStudent('importRecoveredCatalog', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const parsed = recoveredSelectionSchema.safeParse({
      storeId: form.get('storeId'),
      productIds: form.getAll('productId'),
    });
    if (!parsed.success) {
      redirect(`${path}?resultado=invalid`);
    }

    let count: number | null;
    try {
      count = await importRecoveredProducts(db.$client, userId, parsed.data, session.session.id);
    } catch (error) {
      reportCatalogWriteFailure('import', error);
      redirect(`${path}?resultado=unavailable`);
    }

    if (count === null) {
      redirect(`${path}?resultado=unavailable`);
    }

    revalidatePath(path);
    revalidatePath('/loja-pronta');
    redirect(`${path}?store=${parsed.data.storeId}&resultado=imported&quantidade=${count}`);
  });
}

export async function saveRecoveredCatalogReview(form: FormData): Promise<void> {
  return runAsStudent('saveRecoveredCatalogReview', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const parsed = catalogReviewSchema.safeParse({
      productId: form.get('productId'),
      revision: form.get('revision'),
      title: form.get('title'),
      description: form.get('description'),
      price: form.get('price'),
    });
    if (!parsed.success) {
      redirect(`${path}?resultado=invalid`);
    }

    const reviewPath = `${path}/${parsed.data.productId}`;
    let saved: boolean | null;
    try {
      saved = await saveImportedProductReview(db.$client, userId, parsed.data, session.session.id);
    } catch (error) {
      reportCatalogWriteFailure('review', error);
      redirect(`${reviewPath}?resultado=unavailable`);
    }

    if (saved === null) {
      redirect(`${reviewPath}?resultado=unavailable`);
    }

    revalidatePath(path);
    redirect(`${reviewPath}?resultado=${saved ? 'saved' : 'conflict'}`);
  });
}
