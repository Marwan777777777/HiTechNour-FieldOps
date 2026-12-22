-- All historical deliveries belonged to the original company. Require an
-- explicit organization for new claims, including retries.
alter table daily_report_log
  add column tenant_id integer not null default 1 references organizations(id),
  add column claim_id uuid;
alter table daily_report_log
  alter column tenant_id drop default,
  drop constraint daily_report_log_pkey,
  add primary key (tenant_id, report_date);
