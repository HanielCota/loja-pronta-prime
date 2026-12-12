import { eq, sql } from 'drizzle-orm';
import { cache } from 'react';
import { db } from '@/server/db';
import { logoStudio, storeBrand } from '@/server/db/schema';
import { logoStatus, type LogoStatus } from '../logo-status';
import type { BrandDraft } from '../steps';

/** A marca no banco, pra ler. Quem grava é a marca automática (automatic-brand.ts). */

/** `updatedAt`: muda quando o logo chega, pra imagem do logo salvo não vir velha do cache. */
export type Brand = BrandDraft & {
  logoStatus: LogoStatus;
  completedAt: Date | null;
  publicationFingerprint: string | null;
  updatedAt: Date | null;
};

const EMPTY: Brand = {
  logoStatus: 'pending',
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
      generations: logoStudio.generations,
      hasSavedLogo: sql<boolean>`jsonb_array_length(coalesce(${logoStudio.logos}, '[]'::jsonb)) > 0`,
      reserved: sql<boolean>`coalesce(${storeBrand.logoNextAttemptAt} > now(), false)`,
      retryScheduled: storeBrand.logoRetryScheduled,
    })
    .from(storeBrand)
    .leftJoin(logoStudio, eq(logoStudio.userId, storeBrand.userId))
    .where(eq(storeBrand.userId, userId));
  if (!row) return EMPTY;
  const { generations, hasSavedLogo, reserved, retryScheduled, ...brand } = row;
  return {
    ...brand,
    logoStatus: logoStatus({
      logoImage: brand.logoImage,
      generations,
      hasSavedLogo,
      reserved,
      retryScheduled,
    }),
  };
});
