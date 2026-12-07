import { cache } from 'react';
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  hotmartProductMappings,
  hotmartPurchases,
  hotmartPurchaseAccessRevocations,
  studentExperiences,
  learningVideoVariants,
  historicalSllPurchases,
  manualProductGrants,
} from '@/server/db/schema';
import { isExpertId, type ExpertId } from '@/config/experts';
import { expertContentData } from '../experience';
import type { ContentPreviewKind } from '@/features/admin/content-preview';

export const getStudentExperience = cache(readStudentExperience);

/**
 * Quais cursos do SLL (Pri ou Zé) a aluna pode ver. Com `executor`, a conferência de uma gravação
 * lê pela transação de quem chamou, no mesmo instante do banco.
 */
export async function readStudentExperience(
  userId: string,
  executor: Pick<typeof db, 'select'> = db,
) {
  const now = sql`statement_timestamp()`;
  const [settingsQuery, purchasesQuery, historicalQuery, manualQuery] = [
    executor
      .select()
      .from(studentExperiences)
      .where(eq(studentExperiences.userId, userId))
      .limit(1),
    executor
      .select({ expert: hotmartPurchases.expert })
      .from(hotmartPurchases)
      .innerJoin(
        hotmartProductMappings,
        eq(hotmartPurchases.productUcode, hotmartProductMappings.productUcode),
      )
      .leftJoin(
        hotmartPurchaseAccessRevocations,
        and(
          eq(hotmartPurchaseAccessRevocations.transaction, hotmartPurchases.transaction),
          eq(hotmartPurchaseAccessRevocations.product, 'sll'),
        ),
      )
      .where(
        and(
          isNull(hotmartPurchaseAccessRevocations.transaction),
          eq(hotmartPurchases.userId, userId),
          eq(hotmartPurchases.active, true),
          gt(hotmartPurchases.expiresAt, now),
          lte(hotmartPurchases.purchasedAt, now),
          eq(hotmartProductMappings.access, 'sll'),
        ),
      )
      .orderBy(asc(hotmartPurchases.lastEventAt), asc(hotmartPurchases.transaction)),
    executor
      .select({ transaction: historicalSllPurchases.transaction })
      .from(historicalSllPurchases)
      .where(
        and(
          eq(historicalSllPurchases.userId, userId),
          eq(historicalSllPurchases.active, true),
          isNull(historicalSllPurchases.revokedAt),
          lte(historicalSllPurchases.purchasedAt, now),
          gt(historicalSllPurchases.expiresAt, now),
        ),
      )
      .limit(1),
    executor
      .select({ product: manualProductGrants.product })
      .from(manualProductGrants)
      .where(
        and(
          eq(manualProductGrants.userId, userId),
          eq(manualProductGrants.product, 'sll'),
          or(isNull(manualProductGrants.expiresAt), gt(manualProductGrants.expiresAt, now)),
        ),
      )
      .limit(1),
  ] as const;
  // Uma transação usa uma conexão só do PostgreSQL, que roda uma consulta por vez.
  const [settings, purchases, historical, manual] =
    executor === db
      ? await Promise.all([settingsQuery, purchasesQuery, historicalQuery, manualQuery])
      : [await settingsQuery, await purchasesQuery, await historicalQuery, await manualQuery];
  const allowed: ExpertId[] = [...new Set(purchases.map((row) => row.expert).filter(isExpertId))];
  const profile = settings[0];
  if (historical.length && !allowed.includes('pri')) {
    allowed.push('pri');
  }

  // A escolha manual do curso só vale enquanto o acesso manual ao SLL está em vigor: depois que ele
  // vence ou é removido, a preferência guardada não abre de novo aquele curso.
  if (manual.length && profile?.manualExpert && !allowed.includes(profile.manualExpert)) {
    allowed.push(profile.manualExpert);
  }

  // Um acesso manual sem curso escolhido só cai na Pri quando nenhuma compra indicou o curso.
  if (!allowed.length) {
    allowed.push('pri');
  }

  const expert = profile && allowed.includes(profile.expert) ? profile.expert : allowed[0]!;
  return { expert, allowed };
}

export async function studentContentBlocks<
  T extends { id: string; kind: ContentPreviewKind; data: unknown },
>(userId: string, blocks: T[]) {
  const expert = 'pri';
  if (!(await getStudentExperience(userId)).allowed.includes(expert)) return [];
  const videos = blocks.filter((block) => block.kind === 'video');
  const variants = videos.length
    ? await db
        .select()
        .from(learningVideoVariants)
        .where(
          and(
            inArray(
              learningVideoVariants.blockId,
              videos.map((block) => block.id),
            ),
            eq(learningVideoVariants.expert, expert),
          ),
        )
    : [];
  const byId = new Map(variants.map((row) => [row.blockId, row.publishedVideoId]));
  return blocks.map((block) => ({
    id: block.id,
    kind: block.kind,
    data: expertContentData(block.kind, block.data, expert, byId.get(block.id)),
  }));
}
