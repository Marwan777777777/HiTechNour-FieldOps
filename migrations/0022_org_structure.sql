-- F02: additive departments, teams, dated memberships and reporting.
-- No roster backfill. Existing admin, employee and CEO behavior is unchanged.

create table departments (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  name text not null check (length(trim(name)) between 1 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index departments_tenant_name_uidx
  on departments (tenant_id, lower(trim(name)));

create table teams (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  name text not null check (length(trim(name)) between 1 and 80),
  department_id integer,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references departments(tenant_id, id)
);
create unique index teams_tenant_name_uidx
  on teams (tenant_id, lower(trim(name)));

create table department_members (
  id serial primary key,
  tenant_id integer not null,
  department_id integer not null,
  user_id text not null,
  starts_on date not null,
  ends_on date,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, department_id) references departments(tenant_id, id),
  foreign key (tenant_id, user_id) references profiles(tenant_id, user_id)
);

create table team_members (
  id serial primary key,
  tenant_id integer not null,
  team_id integer not null,
  user_id text not null,
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, team_id) references teams(tenant_id, id),
  foreign key (tenant_id, user_id) references profiles(tenant_id, user_id)
);

create table reporting_lines (
  id serial primary key,
  tenant_id integer not null,
  manager_id text not null,
  member_id text not null,
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (manager_id <> member_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, manager_id) references profiles(tenant_id, user_id),
  foreign key (tenant_id, member_id) references profiles(tenant_id, user_id)
);

create index department_members_user_idx on department_members (tenant_id, user_id, starts_on);
create index team_members_user_idx on team_members (tenant_id, user_id, starts_on);
create index reporting_lines_member_idx on reporting_lines (tenant_id, member_id, starts_on);

create function htn_fixed_tenant_org() returns trigger language plpgsql as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'TENANT_MISMATCH' using errcode = '23514';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['departments','teams','department_members','team_members','reporting_lines'] loop
    execute format('create trigger htn_fixed_tenant before update of tenant_id on %I
      for each row execute function htn_fixed_tenant_org()', t);
  end loop;
end $$;
