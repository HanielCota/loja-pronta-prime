import { redirect } from 'next/navigation';
import { BRAND_PATH } from '@/features/brand/steps';

/**
 * Endereços dos passos antigos da marca (nome, logo, texto, revisão): a marca sai pronta sozinha,
 * então todos levam pra página da marca.
 */
export default function BrandStepPage() {
  redirect(BRAND_PATH);
}
