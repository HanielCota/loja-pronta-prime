import { sql } from 'drizzle-orm';
import type { db } from '@/server/db';
import { observationAuthorization } from './observation-scope';
import {
  assistantCategoryExperiments,
  shopeeCollectionRuns,
  shopeeMetricSnapshots,
} from '@/server/db/schema';

type CategoryObservation = {
  experiment_id: string;
  item_id: number;
  category_id: number;
  views: number | null;
  impressions: number | null;
  clicks: number | null;
};

const counters = ['views', 'impressions', 'clicks'] as const;
const maximum = Number.MAX_SAFE_INTEGER;

/** Compute each item's last break once and compare it against each experiment's baseline. */
export function readCategoryObservation(
  tx: Pick<typeof db, 'execute' | 'select'>,
  experiments: readonly { id: string }[],
  scope: {
    userId: string;
    shopId: number;
    applicationId: string;
    latestId: string;
    authorizationId: string;
  },
) {
  const flags = counters.map((name) => {
    const field = sql.identifier(name);
    return sql`max(current.position) filter (where current.${field} is null
      or current.${field} not between 0 and ${maximum} or current.${field} < previous.${field}) as ${field}`;
  });
  const differences = counters.map((name) => {
    const field = sql.identifier(name);
    return sql`case when coalesce(breaks.${field}, 0) <= baseline.position
      and initial.${field} between 0 and ${maximum} and final.${field} between initial.${field} and ${maximum}
      then (final.${field} - initial.${field})::double precision end as ${field}`;
  });

  return tx.execute<CategoryObservation>(sql`
    with compared as materialized (
      select experiment.id, experiment.baseline_run_id, item.item_id, baseline.started_at
      from ${assistantCategoryExperiments} experiment
      join ${shopeeCollectionRuns} baseline on baseline.id = experiment.baseline_run_id
      cross join lateral (values (experiment.left_item_id), (experiment.right_item_id)) item(item_id)
      where experiment.id in (${sql.join(
        experiments.map(({ id }) => sql`${id}`),
        sql`, `,
      )})
        and experiment.user_id = ${scope.userId} and experiment.shop_id = ${scope.shopId}
        and experiment.application_id = ${scope.applicationId}
        and baseline.user_id = ${scope.userId}
        and baseline.shop_id = ${scope.shopId}
        and baseline.application_id = ${scope.applicationId}
        and baseline.status = 'completed'
    ), ordered_runs as materialized (
      select id, date_trunc('milliseconds', started_at) as sampled_at,
        row_number() over (order by started_at, id) as position
      from ${shopeeCollectionRuns}
      where user_id = ${scope.userId} and shop_id = ${scope.shopId}
        and application_id = ${scope.applicationId} and status = 'completed'
        and ${observationAuthorization(tx, scope.userId, scope)}
        and (completed_at is null or completed_at <= transaction_timestamp())
        and started_at >= (select min(started_at) from compared)
        and (started_at, id) <= (select started_at, id from ${shopeeCollectionRuns} where id = ${scope.latestId})
    ), observed as materialized (
      select runs.*, item.item_id, snapshot.category_id, snapshot.views, snapshot.impressions, snapshot.clicks
      from ordered_runs runs cross join (select distinct item_id from compared) item
      left join ${shopeeMetricSnapshots} snapshot on snapshot.run_id = runs.id and snapshot.item_id = item.item_id
    ), broken as (
      select current.item_id, max(current.position) filter (where
        current.category_id is null or current.category_id not between 1 and ${maximum}
        or current.category_id <> previous.category_id or current.sampled_at <= previous.sampled_at
      ) as structure, ${sql.join(flags, sql`, `)}
      from observed current
      left join observed previous on previous.item_id = current.item_id and previous.position = current.position - 1
      group by current.item_id
    )
    select compared.id as experiment_id, compared.item_id::double precision as item_id,
      final.category_id::double precision as category_id, ${sql.join(differences, sql`, `)}
    from compared
    join ordered_runs baseline on baseline.id = compared.baseline_run_id
    join observed initial on initial.id = baseline.id and initial.item_id = compared.item_id
    join observed final on final.id = ${scope.latestId} and final.item_id = compared.item_id
    join broken breaks on breaks.item_id = compared.item_id
    where final.sampled_at > baseline.sampled_at and coalesce(breaks.structure, 0) <= baseline.position
      and initial.category_id between 1 and ${maximum}
      and compared.item_id between 1 and ${maximum}
  `);
}
