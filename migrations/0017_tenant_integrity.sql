-- Legacy audit records can outlive their profile. Never guess a company for
-- orphaned records. Retain them for operator review outside tenant reports.
alter table activity_logs add column tenant_id integer references organizations(id);
update activity_logs a set tenant_id = p.tenant_id from profiles p where p.user_id = a.user_id;
create trigger htn_10_fill_tenant before insert on activity_logs
  for each row execute function htn_fill_tenant_from_user();
create index idx_activity_tenant_time on activity_logs (tenant_id, created_at desc);

-- Preserve existing single-column FKs and their cascade / SET NULL behavior.
-- Composite references also guard changes to either side after insertion.
alter table profiles add unique (tenant_id, user_id);
alter table sites add unique (tenant_id, id);
alter table site_groups add unique (tenant_id, id);
alter table tasks add unique (tenant_id, id);
alter table reports add unique (tenant_id, id);
alter table surveys add unique (tenant_id, id);
alter table evidence_photos add unique (tenant_id, id);
alter table checkins add unique (tenant_id, id, user_id);

alter table sites add foreign key (tenant_id, group_id) references site_groups(tenant_id, id);
alter table tasks
  add foreign key (tenant_id, created_by) references profiles(tenant_id, user_id),
  add foreign key (tenant_id, assignee_id) references profiles(tenant_id, user_id);
alter table evidence_photos
  add foreign key (tenant_id, task_id) references tasks(tenant_id, id),
  add foreign key (tenant_id, report_id) references reports(tenant_id, id);
alter table expenses
  add foreign key (tenant_id, task_id) references tasks(tenant_id, id),
  add foreign key (tenant_id, reviewed_by) references profiles(tenant_id, user_id),
  add foreign key (tenant_id, receipt_photo_id) references evidence_photos(tenant_id, id);
alter table checkins
  add foreign key (tenant_id, created_by) references profiles(tenant_id, user_id),
  add foreign key (tenant_id, reversed_by) references profiles(tenant_id, user_id);
alter table attendance_requests
  add foreign key (tenant_id, reviewed_by) references profiles(tenant_id, user_id);

alter table survey_answers add column tenant_id integer;
update survey_answers a set tenant_id = p.tenant_id from profiles p where p.user_id = a.user_id;
alter table survey_answers alter column tenant_id set not null,
  add foreign key (tenant_id, survey_id) references surveys(tenant_id, id);
create trigger htn_10_fill_tenant before insert on survey_answers
  for each row execute function htn_fill_tenant_from_user();

alter table manual_attendance_audit add column tenant_id integer;
update manual_attendance_audit a set tenant_id = c.tenant_id from checkins c where c.id = a.checkin_id;
alter table manual_attendance_audit alter column tenant_id set not null,
  add foreign key (tenant_id, admin_id) references profiles(tenant_id, user_id),
  add foreign key (tenant_id, checkin_id, target_user_id) references checkins(tenant_id, id, user_id);
create function htn_audit_tenant() returns trigger language plpgsql as $$
begin
  if new.tenant_id is null then
    select tenant_id into new.tenant_id from checkins where id = new.checkin_id;
  end if;
  return new;
end $$;
create trigger htn_audit_tenant before insert on manual_attendance_audit
  for each row execute function htn_audit_tenant();

do $$
declare t text;
begin
  foreach t in array array['assignments','checkins','attendance_requests','reports',
      'leave_requests','expenses','evidence_photos','survey_answers'] loop
    execute format('alter table %I add foreign key (tenant_id, user_id) references profiles(tenant_id, user_id)', t);
    if t not in ('leave_requests','survey_answers') then
      execute format('alter table %I add foreign key (tenant_id, site_id) references sites(tenant_id, id)', t);
    end if;
  end loop;
end $$;
alter table tasks add foreign key (tenant_id, site_id) references sites(tenant_id, id);

-- Tenant transfer is not an ordinary update. Even a profile without punches
-- may own non-tenant-keyed subscriptions, notifications or skill records.
create function htn_fixed_tenant() returns trigger language plpgsql as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'TENANT_MISMATCH' using errcode = '23514';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['profiles','sites','site_groups','surveys','announcements',
      'assignments','checkins','attendance_requests','reports','tasks','leave_requests',
      'expenses','evidence_photos','survey_answers','manual_attendance_audit','activity_logs'] loop
    execute format('create trigger htn_fixed_tenant before update of tenant_id on %I
      for each row execute function htn_fixed_tenant()', t);
  end loop;
end $$;

-- Preserve event conflict checks across workers in one organization while
-- allowing independent devices in different organizations to use the same ID.
alter table attendance_requests
  add unique (tenant_id, client_event_id),
  drop constraint attendance_requests_client_event_id_key;
