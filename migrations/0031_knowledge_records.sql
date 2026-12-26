-- F10 follow-through: revision source fields, immutable manuals, incident work-order links.
-- Exact search only. No embeddings or RAG.

alter table manual_revisions
  add column if not exists page_ref text not null default '',
  add column if not exists source_file text not null default '';

alter table incidents
  drop constraint if exists incidents_related_task_fk;
alter table incidents
  add constraint incidents_related_task_fk
  foreign key (tenant_id, related_task_id) references tasks(tenant_id, id);

alter table incidents
  drop constraint if exists incidents_verified_evidence;
alter table incidents
  add constraint incidents_verified_evidence
  check (resolution_status <> 'verified' or length(trim(verification_evidence)) > 0);

create index if not exists manuals_language_idx on manuals (tenant_id, language);
create index if not exists incidents_model_idx on incidents (tenant_id, lower(product_model));
create index if not exists incidents_status_idx on incidents (tenant_id, resolution_status);

create or replace function htn_manual_revision_immutable() returns trigger
language plpgsql as $$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.manual_id is distinct from old.manual_id
     or new.revision is distinct from old.revision
     or new.firmware_or_software is distinct from old.firmware_or_software
     or new.section is distinct from old.section
     or new.page_ref is distinct from old.page_ref
     or new.source_file is distinct from old.source_file
     or new.body is distinct from old.body
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'MANUAL_REVISION_IMMUTABLE' using errcode = '23514';
  end if;
  if old.approved = true and new.approved = false then
    raise exception 'MANUAL_REVISION_IMMUTABLE' using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists htn_manual_revision_immutable on manual_revisions;
create trigger htn_manual_revision_immutable
  before update on manual_revisions
  for each row execute function htn_manual_revision_immutable();

create or replace function htn_manual_revision_keep() returns trigger
language plpgsql as $$
begin
  raise exception 'MANUAL_REVISION_IMMUTABLE' using errcode = '23514';
end
$$;

drop trigger if exists htn_manual_revision_keep on manual_revisions;
create trigger htn_manual_revision_keep
  before delete on manual_revisions
  for each row execute function htn_manual_revision_keep();
