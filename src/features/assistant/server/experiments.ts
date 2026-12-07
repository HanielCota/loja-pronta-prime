import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistantCategoryExperiments,
  shopeeCollectionRuns,
  shopeeConnections,
} from '@/server/db/schema';
import { shopeeApplicationId } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { shopeeConnectionFor } from '@/features/shopee/server/connection';
import { compareCategories, type MetricWindow } from '../model';
import { trafficReportSchema } from '@/features/shopee/traffic-report';
import { readCategoryObservation } from './category-observation';
import { observationAuthorization } from './observation-scope';

export async function readCategoryExperiments(userId: string) {
  const config = getShopeeConfiguration();
  if (!config) {
    return [];
  }

  const applicationId = shopeeApplicationId(config);
  const data = await db.transaction(
    async (tx) => {
      const [connection] = await tx
        .select({
          shopId: shopeeConnections.shopId,
          revokedAt: shopeeConnections.revokedAt,
          authorizationId: shopeeConnections.authorizationId,
        })
        .from(shopeeConnections)
        .where(shopeeConnectionFor(userId, applicationId));
      if (!connection || connection.revokedAt) {
        return null;
      }

      const { shopId } = connection;
      const experiments = await tx
        .select()
        .from(assistantCategoryExperiments)
        .where(
          and(
            eq(assistantCategoryExperiments.userId, userId),
            eq(assistantCategoryExperiments.shopId, shopId),
            eq(assistantCategoryExperiments.applicationId, applicationId),
          ),
        )
        .orderBy(
          desc(assistantCategoryExperiments.createdAt),
          desc(assistantCategoryExperiments.id),
        )
        .limit(50);
      if (!experiments.length) {
        return null;
      }

      const sameShop = and(
        eq(shopeeCollectionRuns.userId, userId),
        eq(shopeeCollectionRuns.shopId, shopId),
        eq(shopeeCollectionRuns.applicationId, applicationId),
        eq(shopeeCollectionRuns.status, 'completed'),
        observationAuthorization(tx, userId, {
          shopId,
          applicationId,
          authorizationId: connection.authorizationId,
        }),
        sql`${shopeeCollectionRuns.startedAt} <= transaction_timestamp()`,
        sql`(${shopeeCollectionRuns.completedAt} is null or ${shopeeCollectionRuns.completedAt} <= transaction_timestamp())`,
      );
      const [latest] = await tx
        .select({
          id: shopeeCollectionRuns.id,
          startedAt: shopeeCollectionRuns.startedAt,
          trafficReport: shopeeCollectionRuns.trafficReport,
        })
        .from(shopeeCollectionRuns)
        .where(sameShop)
        .orderBy(desc(shopeeCollectionRuns.startedAt), desc(shopeeCollectionRuns.id))
        .limit(1);
      const baselines = await tx
        .select({ id: shopeeCollectionRuns.id, startedAt: shopeeCollectionRuns.startedAt })
        .from(shopeeCollectionRuns)
        .where(
          and(
            sameShop,
            inArray(
              shopeeCollectionRuns.id,
              experiments.map(({ baselineRunId }) => baselineRunId),
            ),
          ),
        );
      const baselineById = new Map(baselines.map((baseline) => [baseline.id, baseline.startedAt]));
      const compared = experiments.filter(
        ({ baselineRunId }) =>
          latest && latest.id !== baselineRunId && baselineById.has(baselineRunId),
      );
      const observations =
        latest && compared.length
          ? (
              await readCategoryObservation(tx, compared, {
                userId,
                applicationId,
                shopId,
                latestId: latest.id,
                authorizationId: connection.authorizationId,
              })
            ).rows
          : [];
      return { shopId, experiments, latest, baselineById, observations };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  if (!data) {
    return [];
  }

  const { latest, baselineById } = data;
  const byExperimentAndItem = new Map(
    data.observations.map((row) => [`${row.experiment_id}:${row.item_id}`, row]),
  );
  const parsedReport = trafficReportSchema.safeParse(latest?.trafficReport);
  const report =
    parsedReport.success &&
    latest &&
    parsedReport.data.shopId === data.shopId &&
    parsedReport.data.applicationId === applicationId &&
    Date.parse(parsedReport.data.end) <= latest.startedAt.getTime()
      ? parsedReport.data
      : null;
  const reportedItems = new Map(report?.items.map((row) => [row.itemId, row]));
  const reportStart = report ? Date.parse(report.start) : NaN;
  const latestTime = latest?.startedAt.toISOString();

  return data.experiments.map((experiment) => {
    const baseline = baselineById.get(experiment.baselineRunId);
    let result:
      | (ReturnType<typeof compareCategories> & { start?: string; end?: string; source?: string })
      | {
          status: 'pending';
          message: string;
          source?: undefined;
          leftCtr?: undefined;
          rightCtr?: undefined;
          start?: undefined;
          end?: undefined;
          preferredItemId?: undefined;
        } = {
      status: 'pending',
      message: 'Aguardando uma nova coleta para comparar o período.',
    };
    if (baseline && latestTime && latest?.id !== experiment.baselineRunId) {
      const start = baseline.toISOString();
      const window = (itemId: number): MetricWindow | null => {
        const row = byExperimentAndItem.get(`${experiment.id}:${itemId}`);
        return row
          ? {
              itemId,
              categoryId: row.category_id,
              start,
              end: latestTime,
              views: row.views,
              impressions: row.impressions,
              clicks: row.clicks,
              sales: null,
            }
          : null;
      };
      const left = window(experiment.leftItemId);
      const right = window(experiment.rightItemId);
      result =
        left && right
          ? compareCategories(left, right, experiment.minViews)
          : {
              status: 'incomparable',
              message:
                'A categoria, o contador ou a disponibilidade dos anúncios mudou no período. Comece uma nova comparação.',
            };
    }

    if (report && baseline && reportStart >= baseline.getTime()) {
      const left = reportedItems.get(experiment.leftItemId);
      const right = reportedItems.get(experiment.rightItemId);
      if (left && right) {
        result = {
          ...compareCategories(
            { ...left, start: report.start, end: report.end },
            { ...right, start: report.start, end: report.end },
            experiment.minViews,
          ),
          start: report.start,
          end: report.end,
          source: report.source,
        };
      }
    }

    return { ...experiment, result };
  });
}
