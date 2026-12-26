-- F03: explicit scoped grants. A reporting line alone grants no access.
-- Legacy admin and CEO company-wide reads stay unchanged.

create table scoped_grants (
  id serial primary key,
  tenant_id integer not null,
  user_id text not null,
  grant_kind text not null check (grant_kind in (
    'department_assignments_read',
    'hr_staffing_read',
    'contract_presales',
    'contract_installation',
    'contract_status_read',
    'knowledge_review'
  )),
  department_id integer,
  starts_on date not null,
  ends_on date,
  revoked_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, user_id) references profiles(tenant_id, user_id),
  foreign key (tenant_id, department_id) references departments(tenant_id, id)
);

create index scoped_grants_user_idx on scoped_grants (tenant_id, user_id, grant_kind);

create trigger htn_fixed_tenant before update of tenant_id on scoped_grants
  for each row execute function htn_fixed_tenant_org();
