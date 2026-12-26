-- Serialize one current approved manual revision and snapshot privilege targets.

alter table privilege_requests
  add column if not exists target_role text,
  add column if not exists target_token_version integer;

with ranked as (
  select id, tenant_id, manual_id,
    row_number() over (partition by tenant_id, manual_id order by revision desc, id desc) as rn
  from manual_revisions
  where approved = true and superseded_by is null
)
update manual_revisions r
set superseded_by = keeper.id
from ranked extra
join ranked keeper
  on keeper.tenant_id = extra.tenant_id
 and keeper.manual_id = extra.manual_id
 and keeper.rn = 1
where extra.rn > 1
  and r.tenant_id = extra.tenant_id
  and r.id = extra.id
  and r.superseded_by is null;

create unique index if not exists manual_revisions_one_current_idx
  on manual_revisions (tenant_id, manual_id)
  where approved = true and superseded_by is null;
