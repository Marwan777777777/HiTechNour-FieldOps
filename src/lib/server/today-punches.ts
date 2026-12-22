import type { Sql } from "@/lib/db";

export async function loadTodayPunches(sql: Sql, today: string, tenantId: number) {
  return sql<{
    id: number;
    user_id: string;
    full_name: string;
    type: string;
    distance_meters: number;
    status: string;
    created_at: string;
    actual_time?: string;
    site_id: number;
    site_name: string;
    is_manual: boolean;
    source: string;
  }>`
    with open_shifts as (
      select distinct on (user_id) id, type
      from checkins
      where tenant_id = ${tenantId} and is_reversed = false
      order by user_id, actual_time desc, id desc
    )
    select c.id, c.site_id, p.user_id, p.full_name, c.type, c.distance_meters, c.status,
           c.created_at::text as created_at, c.actual_time::text as actual_time, s.name as site_name,
           c.is_manual, c.source
    from checkins c
    join profiles p on p.user_id = c.user_id and p.tenant_id = c.tenant_id
    join sites s on s.id = c.site_id and s.tenant_id = c.tenant_id
    where c.tenant_id = ${tenantId} and c.is_reversed = false
      and ((c.actual_time at time zone 'Africa/Cairo')::date = ${today}::date
       -- keep anyone who never checked out on the list, even from a past day,
       -- so the admin can see them and press "Close shift" manually
       or c.id in (select id from open_shifts where type = 'check_in'))
    order by c.actual_time desc
    limit 200`;
}
