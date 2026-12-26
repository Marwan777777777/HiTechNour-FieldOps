-- First project-management slice: boards and board tasks.
-- Existing site work orders stay on tasks with a null board_id.

create table boards (
  id serial primary key,
  tenant_id integer not null references organizations(id),
  name text not null check (length(trim(name)) between 1 and 120),
  project_id integer,
  archived_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects(tenant_id, id),
  foreign key (tenant_id, created_by) references profiles(tenant_id, user_id)
);

create table board_columns (
  id serial primary key,
  tenant_id integer not null,
  board_id integer not null,
  name text not null check (length(trim(name)) between 1 and 80),
  position integer not null,
  unique (tenant_id, id),
  unique (tenant_id, board_id, position),
  foreign key (tenant_id, board_id) references boards(tenant_id, id)
);

alter table tasks add column board_id integer;
alter table tasks add column column_id integer;
alter table tasks add column board_position integer not null default 0;
alter table tasks
  add foreign key (tenant_id, board_id) references boards(tenant_id, id),
  add foreign key (tenant_id, column_id) references board_columns(tenant_id, id);

create index idx_tasks_board on tasks (tenant_id, board_id, column_id, board_position);

create trigger htn_fixed_tenant before update of tenant_id on boards
  for each row execute function htn_fixed_tenant_org();
create trigger htn_fixed_tenant before update of tenant_id on board_columns
  for each row execute function htn_fixed_tenant_org();
