import { cache } from 'react';
import { redirect } from 'next/navigation';
import { env } from '@/config/env';
import { requireProduct } from '@/features/products/server/access';
import { canSeeSllNewArea } from '../new-area';

/** Esta aluna (ou admin) vê a área nova do SLL? Confere o acesso ao SLL antes. */
export const hasSllNewArea = cache(async () => {
  const { session } = await requireProduct('sll');
  return canSeeSllNewArea({
    mode: env.SLL_NEW_AREA,
    previewEmails: env.SLL_NEW_AREA_PREVIEW_EMAILS,
    email: session.user.email,
    role: session.user.role,
  });
});

/** As páginas que só existem na área nova levam quem não está na prévia de volta ao painel. */
export async function requireSllNewArea() {
  if (!(await hasSllNewArea())) redirect('/sll');
}
