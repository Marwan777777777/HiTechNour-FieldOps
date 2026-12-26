-- F09: contract review to staffing. Prices stay off the HR handoff.
-- Department names are not hardcoded. Retries reuse the original request.

create table contract_cases (
  id serial primary key,
  tenant_id integer not null,
  title text not null check (length(trim(title)) between 1 and 160),
  site_id integer,
  project_id integer,
  status text not null default 'draft' check (status in (
    'draft', 'submitted', 'returned', 'accepted', 'staffing_requested', 'closed'
  )),
  current_revision integer not null default 1,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites(tenant_id, id),
  foreign key (tenant_id, project_id) references projects(tenant_id, id),
  foreign key (tenant_id, created_by) references profiles(tenant_id, user_id)
);

create table contract_revisions (
  id serial primary key,
  tenant_id integer not null,
  case_id integer not null,
  revision integer not null,
  scope text not null default '',
  prerequisites text not null default '',
  open_questions text not null default '',
  commercial_note text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, case_id, revision),
  foreign key (tenant_id, case_id) references contract_cases(tenant_id, id),
  foreign key (tenant_id, created_by) references profiles(tenant_id, user_id)
);

create table contract_reviews (
  id serial primary key,
  tenant_id integer not null,
  case_id integer not null,
  revision integer not null,
  reviewer_id text not null,
  decision text not null check (decision in ('accepted', 'returned')),
  issues text not null default '',
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, case_id, revision),
  foreign key (tenant_id, case_id) references contract_cases(tenant_id, id),
  foreign key (tenant_id, reviewer_id) references profiles(tenant_id, user_id)
);

create table staffing_requests (
  id serial primary key,
  tenant_id integer not null,
  case_id integer not null,
  revision integer not null,
  starts_on date not null,
  ends_on date not null,
  headcount integer not null check (headcount between 1 and 500),
  skills text not null default '',
  site_id integer,
  access_requirements text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, case_id),
  check (ends_on >= starts_on),
  foreign key (tenant_id, case_id) references contract_cases(tenant_id, id),
  foreign key (tenant_id, site_id) references sites(tenant_id, id),
  foreign key (tenant_id, created_by) references profiles(tenant_id, user_id)
);

create trigger htn_fixed_tenant before update of tenant_id on contract_cases
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on contract_revisions
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on contract_reviews
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on staffing_requests
  for each row execute function htn_fixed_tenant_org();
