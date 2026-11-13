import { and, desc, eq, exists, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { cache } from 'react';
import { z } from 'zod';
import { db } from '@/server/db';
import {
  assistantPlans,
  assistantPlanProgress,
  assistantPlaybooks,
  shopeeConnections,
  sllPlanIntake,
  studentProducts,
  user,
  learningLessons,
  learningModules,
  learningStages,
  learningTracks,
} from '@/server/db/schema';
import {
  planActionSchema,
  planContextSchema,
  planNeedsHistory,
  playbookSchema,
  starterPlaybooks,
  type Strategy,
} from '../model';
import { shopeeApplicationId } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { readStudentExperience } from '@/features/sll/server/experience';
import type { SllPlanStoreAge } from '@/features/sll/plan-intake';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockAssistantPlan(tx: Transaction, userId: string) {
  // Match the account lock used by Hotmart and manual entitlement mutations.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assistant-plan:${userId}`}))`);
  const [account] = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.id, userId),
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        exists(
          tx
            .select({ id: studentProducts.userId })
            .from(studentProducts)
            .where(
              and(
                eq(studentProducts.userId, userId),
                eq(studentProducts.product, 'sll'),
                effectiveProductAccess(),
              ),
            ),
        ),
      ),
    )
    .for('share');
  return Boolean(account && (await readStudentExperience(userId, tx)).allowed.includes('pri'));
}

export async function recordAssistantIntake(
  userId: string,
  storeAge: SllPlanStoreAge,
  keepExisting = false,
) {
  return db.transaction(async (tx) => {
    if (!(await lockAssistantPlan(tx, userId))) {
      return false;
    }

    const [active] = await tx
      .select({ id: assistantPlans.id })
      .from(assistantPlans)
      .where(and(eq(assistantPlans.userId, userId), eq(assistantPlans.active, true)));
    if (active) {
      return false;
    }

    const write = tx.insert(sllPlanIntake).values({ userId, storeAge });
    if (keepExisting) {
      await write.onConflictDoNothing();
    } else {
      await write.onConflictDoUpdate({
        target: sllPlanIntake.userId,
        set: { storeAge, updatedAt: new Date() },
      });
    }

    return true;
  });
}

export async function archiveAssistantPlan(userId: string) {
  return db.transaction(async (tx) => {
    if (!(await lockAssistantPlan(tx, userId))) {
      return false;
    }

    await tx
      .update(assistantPlans)
      .set({ active: false })
      .where(and(eq(assistantPlans.userId, userId), eq(assistantPlans.active, true)));
    await tx.delete(sllPlanIntake).where(eq(sllPlanIntake.userId, userId));
    return true;
  });
}

export async function getAssistantPlan(userId: string) {
  const [record] = await db
    .select({
      plan: assistantPlans,
      intake: sllPlanIntake,
      completedIds: sql<string[]>`array(select ${assistantPlanProgress.actionId}
        from ${assistantPlanProgress} where ${assistantPlanProgress.planId} = ${assistantPlans.id})`,
    })
    .from(user)
    .leftJoin(
      assistantPlans,
      and(eq(assistantPlans.userId, user.id), eq(assistantPlans.active, true)),
    )
    .leftJoin(sllPlanIntake, eq(sllPlanIntake.userId, user.id))
    .where(eq(user.id, userId));
  return {
    plan: record?.plan ?? undefined,
    completedIds: record?.completedIds ?? [],
    intake: record?.intake ?? undefined,
  };
}

export async function createAssistantPlan(userId: string, input: unknown) {
  const context = planContextSchema.parse(input);
  if (planNeedsHistory(context.storeAge)) {
    return null;
  }

  return db.transaction(async (tx) => {
    if (!(await lockAssistantPlan(tx, userId))) {
      return null;
    }

    const [existing] = await tx
      .select()
      .from(assistantPlans)
      .where(and(eq(assistantPlans.userId, userId), eq(assistantPlans.active, true)));
    if (existing) {
      return existing;
    }

    const [playbook] = await tx
      .select()
      .from(assistantPlaybooks)
      .where(
        and(
          eq(assistantPlaybooks.strategy, context.strategy),
          isNotNull(assistantPlaybooks.publishedAt),
          isNull(assistantPlaybooks.archivedAt),
        ),
      )
      .orderBy(
        desc(assistantPlaybooks.revision),
        desc(assistantPlaybooks.createdAt),
        desc(assistantPlaybooks.id),
      )
      .limit(1);
    if (!playbook) return null;
    const validated = playbookSchema.parse(playbook);
    const config = getShopeeConfiguration();
    const connections = await tx
      .select({ shopId: shopeeConnections.shopId, applicationId: shopeeConnections.applicationId })
      .from(shopeeConnections)
      .where(
        and(
          eq(shopeeConnections.userId, userId),
          config ? eq(shopeeConnections.applicationId, shopeeApplicationId(config)) : undefined,
          sql`${shopeeConnections.revokedAt} is null`,
        ),
      )
      .limit(2);
    const connection = connections.length === 1 ? connections[0] : undefined;
    const [created] = await tx
      .insert(assistantPlans)
      .values({
        userId,
        playbookId: playbook.id,
        revision: playbook.revision,
        strategy: context.strategy,
        storeAge: context.storeAge,
        actions: validated.actions,
        shopId: connection?.shopId ?? null,
        applicationId: connection?.applicationId ?? null,
      })
      .returning();
    await tx
      .insert(sllPlanIntake)
      .values({ userId, storeAge: context.storeAge })
      .onConflictDoUpdate({
        target: sllPlanIntake.userId,
        set: { storeAge: context.storeAge, updatedAt: new Date() },
      });
    return created ?? null;
  });
}

export async function setAssistantTask(
  userId: string,
  planId: string,
  actionId: string,
  completed: boolean,
) {
  const parsed = z.uuid().safeParse(planId);
  if (!parsed.success) {
    return false;
  }

  return db.transaction(async (tx) => {
    if (!(await lockAssistantPlan(tx, userId))) {
      return false;
    }

    const [plan] = await tx
      .select()
      .from(assistantPlans)
      .where(
        and(
          eq(assistantPlans.id, parsed.data),
          eq(assistantPlans.userId, userId),
          eq(assistantPlans.active, true),
        ),
      )
      .for('update');
    if (!Array.isArray(plan?.actions) || !plan.actions.some((action) => action?.id === actionId)) {
      return false;
    }

    if (completed) {
      await tx.insert(assistantPlanProgress).values({ planId, actionId }).onConflictDoNothing();
      return true;
    }
    await tx
      .delete(assistantPlanProgress)
      .where(
        and(eq(assistantPlanProgress.planId, planId), eq(assistantPlanProgress.actionId, actionId)),
      );
    return true;
  });
}

async function readAssistantLessonReferences(userId: string, tx?: Transaction) {
  const [plan] = await (tx ?? db)
    .select({ actions: assistantPlans.actions })
    .from(assistantPlans)
    .where(and(eq(assistantPlans.userId, userId), eq(assistantPlans.active, true)));
  const references = new Set<string>();
  if (Array.isArray(plan?.actions)) {
    for (const action of plan.actions) {
      const parsed = planActionSchema.safeParse(action);
      if (parsed.success && parsed.data.lessonId) {
        references.add(parsed.data.lessonId);
      }
    }
  }

  return references;
}

// Material lists can check several lessons in one render.
const getAssistantLessonReferences = cache(readAssistantLessonReferences);

export async function hasAssistantLessonReference(
  userId: string,
  lessonId: string,
  tx?: Transaction,
) {
  const references = await (tx
    ? readAssistantLessonReferences(userId, tx)
    : getAssistantLessonReferences(userId));
  return references.has(lessonId);
}

export async function lockPlaybookStrategy(tx: Transaction, strategy: Strategy) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`assistant-playbook:${strategy}`}))`,
  );
}

export async function prepareAssistantPlaybookDrafts(actorId: string) {
  await db.transaction(async (tx) => {
    for (const book of starterPlaybooks()) {
      await lockPlaybookStrategy(tx, book.strategy);
      const [existing] = await tx
        .select({ id: assistantPlaybooks.id })
        .from(assistantPlaybooks)
        .where(eq(assistantPlaybooks.strategy, book.strategy))
        .limit(1);
      if (!existing) {
        await tx.insert(assistantPlaybooks).values({ ...book, updatedBy: actorId });
      }
    }
  });
}

export async function publishAssistantPlaybook(input: unknown, actorId: string, publish: boolean) {
  const parsed = playbookSchema.parse(input);
  return db.transaction(async (tx) => {
    await lockPlaybookStrategy(tx, parsed.strategy);
    const lessonIds = [
      ...new Set(parsed.actions.flatMap((action) => (action.lessonId ? [action.lessonId] : []))),
    ];
    if (lessonIds.length) {
      const lessons = await tx
        .select({ id: learningLessons.id })
        .from(learningLessons)
        .innerJoin(learningModules, eq(learningLessons.moduleId, learningModules.id))
        .innerJoin(learningStages, eq(learningModules.stageId, learningStages.id))
        .innerJoin(learningTracks, eq(learningStages.trackId, learningTracks.id))
        .where(
          and(
            inArray(learningLessons.id, lessonIds),
            eq(learningLessons.status, 'published'),
            eq(learningModules.status, 'published'),
            eq(learningStages.status, 'published'),
            eq(learningTracks.status, 'published'),
            eq(learningTracks.expert, 'pri'),
            isNull(learningLessons.archivedAt),
            isNull(learningModules.archivedAt),
            isNull(learningStages.archivedAt),
            isNull(learningTracks.archivedAt),
          ),
        )
        .orderBy(learningLessons.id)
        .for('share');
      if (lessons.length !== lessonIds.length) {
        return [];
      }
    }

    const [previous] = await tx
      .select({ revision: assistantPlaybooks.revision })
      .from(assistantPlaybooks)
      .where(eq(assistantPlaybooks.strategy, parsed.strategy))
      .orderBy(desc(assistantPlaybooks.revision))
      .limit(1);
    return tx
      .insert(assistantPlaybooks)
      .values({
        ...parsed,
        revision: (previous?.revision ?? 0) + 1,
        updatedBy: actorId,
        publishedAt: publish ? new Date() : null,
      })
      .returning();
  });
}
