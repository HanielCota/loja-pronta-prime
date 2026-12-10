import { eq } from 'drizzle-orm';
import { cache } from 'react';
import { db } from '@/server/db';
import { storeBrand } from '@/server/db/schema';
import type { BrandDraft } from '../steps';

/** A marca no banco, pra ler. Quem grava é a marca automática (automatic-brand.ts). */

/** `updatedAt`: muda quando o logo chega, pra imagem do logo salvo não vir velha do cache. */
export type Brand = BrandDraft & {
  completedAt: Date | null;
  publicationFingerprint: string | null;
  updatedAt: Date | null;
};

const EMPTY: Brand = {
  name: null,
  logoImage: null,
  description: null,
  completedAt: null,
  publicationFingerprint: null,
  updatedAt: null,
};

/** A marca como está (sem linha: nada escolhido ainda). Lida uma vez por requisição. */
export const getBrand = cache(async (userId: string): Promise<Brand> => {
  const [row] = await db
    .select({
      name: storeBrand.name,
      logoImage: storeBrand.logoImage,
      description: storeBrand.description,
      completedAt: storeBrand.completedAt,
      publicationFingerprint: storeBrand.publicationFingerprint,
      updatedAt: storeBrand.updatedAt,
    })
    .from(storeBrand)
    .where(eq(storeBrand.userId, userId));
  return row ?? EMPTY;
});
