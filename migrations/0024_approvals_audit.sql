-- F04/F05: structured audit, comments, module flags and dated delegations.
-- Named approval owners and a recovery role are not seeded.

create table audit_events (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  actor_id text,
  kind text not null,
  target_kind text,
  target_id text,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason text not null default '',
  created_at timestamptz not null default now()
);
create index audit_events_tenant_time on audit_events (tenant_id, created_at desc);

create table record_comments (
  id serial primary key,
  tenant_id integer not null,
  record_kind text not null,
  record_id text not null,
  author_id text not null,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, author_id) references profiles(tenant_id, user_id)
);

create table module_settings (
  tenant_id integer not null references organizations(id),
  module_key text not null,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, module_key)
);

create table approval_delegations (
  id serial primary key,
  tenant_id integer not null,
  workflow text not null check (workflow in ('leave', 'expense', 'report', 'contract', 'privilege')),
  from_user_id text not null,
  to_user_id text not null,
  starts_on date not null,
  ends_on date,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (from_user_id <> to_user_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, from_user_id) references profiles(tenant_id, user_id),
  foreign key (tenant_id, to_user_id) references profiles(tenant_id, user_id)
);

create trigger htn_fixed_tenant before update of tenant_id on record_comments
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on approval_delegations
  for each row execute function htn_fixed_tenant_org();
