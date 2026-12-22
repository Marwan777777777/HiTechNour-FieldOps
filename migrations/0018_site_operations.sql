alter table sites
  add column client text not null default '',
  add column phase text not null default 'survey' check(phase in ('survey','first_fix','second_fix','installation','testing','handover')),
  add column project_status text not null default 'not_started' check(project_status in ('not_started','in_progress','at_risk','delayed','on_hold','completed')),
  add column priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
  add column target_date date;
alter table tasks add column zone text not null default '', add column completion_notes text not null default '';
create table boq_items (
 id serial primary key, tenant_id int not null, site_id int not null, description text not null, unit text not null,
 ordered numeric(14,3) not null check(ordered>0), delivered numeric(14,3) not null default 0,
 installed numeric(14,3) not null default 0, tested numeric(14,3) not null default 0,
 weight numeric(12,3) not null default 1 check(weight>0), revision int not null default 1,
 check(0<=tested and tested<=installed and installed<=delivered and delivered<=ordered),
 unique(site_id,description,unit), foreign key(tenant_id,site_id) references sites(tenant_id,id)
);
create table site_blockers (
 id serial primary key, tenant_id int not null, site_id int not null, user_id text not null,
 title text not null, description text not null, category text not null, responsible text not null,
 priority text not null, raised_on date not null, expected date, affected text not null,
 status text not null default 'open' check(status in ('open','escalated','resolved')),
 resolution text not null default '', photo_id int,
 foreign key(tenant_id,photo_id) references evidence_photos(tenant_id,id),
 foreign key(tenant_id,site_id) references sites(tenant_id,id),
 foreign key(tenant_id,user_id) references profiles(tenant_id,user_id)
);
create table site_reports (
 id serial primary key, tenant_id int not null, site_id int not null, user_id text not null, day date not null,
 version int not null, status text not null check(status in ('draft','submitted','approved','returned')),
 snapshot jsonb not null, photo_id int, created_at timestamptz not null default now(),
 reviewed_by text, reviewed_at timestamptz, feedback text,
 foreign key(tenant_id,site_id) references sites(tenant_id,id),
 foreign key(tenant_id,user_id) references profiles(tenant_id,user_id),
 foreign key(tenant_id,reviewed_by) references profiles(tenant_id,user_id),
 foreign key(tenant_id,photo_id) references evidence_photos(tenant_id,id),
 unique(site_id,day,user_id,version)
);
create function htn_preserve_site_report() returns trigger language plpgsql as $$
begin
 if old.status <> 'submitted' or new.status not in ('approved','returned') or
 (new.snapshot,new.photo_id,new.tenant_id,new.site_id,new.user_id,new.day,new.version) is distinct from
 (old.snapshot,old.photo_id,old.tenant_id,old.site_id,old.user_id,old.day,old.version)
 then raise exception 'IMMUTABLE_REPORT'; end if;
 return new;
end $$;
create trigger htn_report_history before update on site_reports for each row execute function htn_preserve_site_report();
alter table evidence_photos drop constraint evidence_photos_purpose_check,
 add check(purpose in ('expense','task','report','site'));
create index site_blockers_lookup on site_blockers(tenant_id,site_id,status);
create index site_reports_lookup on site_reports(tenant_id,site_id,day desc);
create index boq_lookup on boq_items(tenant_id,site_id);
create index expenses_site_lookup on expenses(tenant_id,site_id,status);
create index tasks_site_lookup on tasks(tenant_id,site_id,status);
