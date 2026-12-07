'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireProductAction } from '@/features/products/server/access';
import { BANNER_KIT_PATH, bannerDraftSchema } from '../model';
import { approveBannerKit, saveBannerKit } from './kit';

const bannerRevision = z.uuid();

export async function saveBanners(form: FormData): Promise<void> {
  return runAsStudent('saveBanners', async () => {
    const { userId } = await requireProductAction('loja-pronta');
    const draft = bannerDraftSchema.safeParse({
      title: form.get('title'),
      subtitle: form.get('subtitle'),
      palette: form.get('palette'),
    });
    const revision = bannerRevision.nullable().safeParse(form.get('revision') || null);
    if (!draft.success || !revision.success) {
      redirect(`${BANNER_KIT_PATH}?resultado=invalid`);
    }

    const saved = await saveBannerKit(userId, revision.data, draft.data);
    revalidatePath(BANNER_KIT_PATH);
    redirect(`${BANNER_KIT_PATH}?resultado=${saved ? 'saved' : 'changed'}`);
  });
}

export async function approveBanners(form: FormData): Promise<void> {
  return runAsStudent('approveBanners', async () => {
    const { userId } = await requireProductAction('loja-pronta');
    const revision = bannerRevision.safeParse(form.get('revision'));
    if (form.get('confirmed') !== 'true' || !revision.success) {
      redirect(`${BANNER_KIT_PATH}?resultado=invalid`);
    }

    const approved = await approveBannerKit(userId, revision.data);
    revalidatePath(BANNER_KIT_PATH);
    redirect(`${BANNER_KIT_PATH}?resultado=${approved ? 'approved' : 'changed'}`);
  });
}
