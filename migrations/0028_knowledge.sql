-- F10: manuals and incidents. Exact search only. No embeddings or RAG.

create table manuals (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  title text not null check (length(trim(title)) between 1 and 160),
  product_model text not null check (length(trim(product_model)) between 1 and 80),
  language text not null default 'en' check (language in ('en', 'ar')),
  access_scope text not null default 'internal' check (access_scope in ('internal', 'restricted')),
  custodian_id text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, custodian_id) references profiles(tenant_id, user_id)
);

create table manual_revisions (
  id serial primary key,
  tenant_id integer not null,
  manual_id integer not null,
  revision integer not null,
  firmware_or_software text not null default '',
  section text not null default '',
  body text not null default '',
  approved boolean not null default false,
  superseded_by integer,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, manual_id, revision),
  foreign key (tenant_id, manual_id) references manuals(tenant_id, id),
  foreign key (tenant_id, created_by) references profiles(tenant_id, user_id),
  foreign key (tenant_id, superseded_by) references manual_revisions(tenant_id, id)
);

create table incidents (
  id serial primary key,
  tenant_id integer not null,
  symptom text not null check (length(trim(symptom)) between 1 and 200),
  error_code text not null default '',
  product_model text not null default '',
  software_version text not null default '',
  context text not null default '',
  observations text not null default '',
  failed_attempts text not null default '',
  resolution_status text not null default 'unresolved'
    check (resolution_status in ('unresolved', 'resolved', 'verified')),
  verification_evidence text not null default '',
  reviewer_id text,
  related_task_id integer,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, reviewer_id) references profiles(tenant_id, user_id),
  foreign key (tenant_id, created_by) references profiles(tenant_id, user_id)
);

create index manuals_model_idx on manuals (tenant_id, lower(product_model));
create index incidents_code_idx on incidents (tenant_id, lower(error_code));

create trigger htn_fixed_tenant before update of tenant_id on manuals
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on manual_revisions
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on incidents
  for each row execute function htn_fixed_tenant_org();
