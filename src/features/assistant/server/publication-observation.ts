import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { observationAuthorization, type ObservationShop } from './observation-scope';
import { shopeeCollectionRuns, shopeeMetricSnapshots } from '@/server/db/schema';

type ObservationEndpoint = {
  first_run_id: string;
  last_run_id: string;
  item_id: number;
  category_id: number;
  first_views: number;
  last_views: number;
  elapsed_ms: number;
};

/** Return only the endpoints after the last break in the listings' shared observation period. */
export function readPublicationObservation(
  userId: string,
  shop: ObservationShop,
  publishedAt: Date,
  itemIds: number[],
  now: Date,
) {
  // A missing sample starts the period at the next run. A change between two usable samples
  // starts it at the later run. Take the latest restart across all five items.
  return db.execute<ObservationEndpoint>(sql`
    with ordered_runs as (
      select id, date_trunc('milliseconds', started_at) as started_at,
        row_number() over (order by started_at, id) as position
      from ${shopeeCollectionRuns}
      where user_id = ${userId}
        and shop_id = ${shop.shopId}
        and application_id = ${shop.applicationId}
        and status = 'completed'
        and ${observationAuthorization(db, userId, shop)}
        and started_at >= ${publishedAt.toISOString()}::timestamptz
        and started_at <= ${now.toISOString()}::timestamptz
        and completed_at <= ${now.toISOString()}::timestamptz
    ), observed as materialized (
      select runs.*, item.item_id, item.ordinality, snapshot.category_id, snapshot.views,
        coalesce(snapshot.category_id between 1 and ${Number.MAX_SAFE_INTEGER}
          and snapshot.views between 0 and ${Number.MAX_SAFE_INTEGER}, false) as usable
      from ordered_runs runs
      cross join unnest(array[${sql.join(
        itemIds.map((id) => sql`${id}`),
        sql`, `,
      )}]::bigint[]) with ordinality as item(item_id, ordinality)
      left join ${shopeeMetricSnapshots} snapshot on snapshot.run_id = runs.id and snapshot.item_id = item.item_id
    ), transitions as (
      select position, case
        when not usable then position + 1
        when lag(usable) over timeline and (
          started_at <= lag(started_at) over timeline
          or category_id <> lag(category_id) over timeline
          or views < lag(views) over timeline
        ) then position
        else 1
      end as restart
      from observed
      window timeline as (partition by item_id order by position)
    ), endpoints as (
      select max(restart) as first_position, max(position) as last_position from transitions
    )
    select first.id as first_run_id, last.id as last_run_id,
      first.item_id::double precision as item_id, last.category_id::double precision as category_id,
      first.views::double precision as first_views, last.views::double precision as last_views,
      (extract(epoch from (last.started_at - first.started_at)) * 1000)::double precision as elapsed_ms
    from endpoints
    join observed first on first.position = endpoints.first_position
    join observed last on last.position = endpoints.last_position and last.item_id = first.item_id
    where endpoints.first_position < endpoints.last_position
    order by first.ordinality
  `);
}
