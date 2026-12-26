-- F06: customers, contacts, projects and project-site links.
-- Historical site metadata is not mapped. Existing site IDs stay unchanged.

create table customers (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  name text not null check (length(trim(name)) between 1 and 120),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index customers_tenant_name_uidx on customers (tenant_id, lower(trim(name)));

create table contacts (
  id serial primary key,
  tenant_id integer not null,
  customer_id integer not null,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  phone text,
  email text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id)
);

create table quotation_revisions (
  id serial primary key,
  tenant_id integer not null,
  customer_id integer not null,
  revision_code text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'superseded')),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, customer_id, revision_code),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id)
);

create table projects (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  customer_id integer,
  quotation_revision_id integer,
  name text not null check (length(trim(name)) between 1 and 120),
  status text not null default 'planned' check (status in ('planned', 'active', 'closed')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, quotation_revision_id),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id),
  foreign key (tenant_id, quotation_revision_id) references quotation_revisions(tenant_id, id)
);

create table project_sites (
  tenant_id integer not null,
  project_id integer not null,
  site_id integer not null,
  primary key (tenant_id, project_id, site_id),
  foreign key (tenant_id, project_id) references projects(tenant_id, id),
  foreign key (tenant_id, site_id) references sites(tenant_id, id)
);

alter table assignments add column project_id integer;
alter table assignments
  add foreign key (tenant_id, project_id) references projects(tenant_id, id);
alter table tasks add column project_id integer;
alter table tasks
  add foreign key (tenant_id, project_id) references projects(tenant_id, id);

create trigger htn_fixed_tenant before update of tenant_id on customers
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on contacts
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on quotation_revisions
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on projects
  for each row execute function htn_fixed_tenant_org();
