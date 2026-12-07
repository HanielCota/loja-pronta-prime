import { revalidatePath, revalidateTag } from 'next/cache';

export const SLL_CONTENT_TAG = 'sll-published-content';
export const SLL_CONTENT_SECONDS = 300;

/** Expire shared catalog reads after the publication transaction commits. */
export function revalidateSllContent() {
  revalidateTag(SLL_CONTENT_TAG, { expire: 0 });
  revalidatePath('/sll', 'layout');
  revalidatePath('/ze-mauro', 'layout');
}
