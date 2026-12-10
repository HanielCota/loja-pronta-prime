import { redirect } from 'next/navigation';
import { BRAND_PATH } from '@/features/brand/steps';

/** Endereço antigo do fim da marca: hoje, a página da marca mostra tudo. */
export default function BrandDonePage() {
  redirect(BRAND_PATH);
}
