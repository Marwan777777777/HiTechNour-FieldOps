-- In-app roles chosen by administrators. Manager and senior stay field roles.
-- They do not receive company-wide desk access.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles
  add constraint profiles_role_check check (role in ('admin', 'employee', 'ceo', 'manager', 'senior'));

create table privilege_requests (
  id serial primary key,
  tenant_id integer not null,
  target_user_id text not null,
  requested_role text not null check (requested_role in ('admin', 'ceo')),
  requested_by text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, target_user_id) references profiles(tenant_id, user_id),
  foreign key (tenant_id, requested_by) references profiles(tenant_id, user_id)
);
create unique index privilege_requests_pending_uidx
  on privilege_requests (tenant_id, target_user_id)
  where status = 'pending';

create trigger htn_fixed_tenant before update of tenant_id on privilege_requests
  for each row execute function htn_fixed_tenant_org();
