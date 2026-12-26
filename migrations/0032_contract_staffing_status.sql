-- F09: keep one current staffing request per case. A later technical revision
-- supersedes the previous request. Requested staffing is not a confirmed assignment.

alter table staffing_requests
  add column if not exists status text not null default 'requested';

alter table staffing_requests
  drop constraint if exists staffing_requests_status_check;

alter table staffing_requests
  add constraint staffing_requests_status_check
  check (status in ('requested', 'superseded'));

alter table staffing_requests
  drop constraint if exists staffing_requests_tenant_id_case_id_key;

create unique index if not exists staffing_requests_current_case_idx
  on staffing_requests (tenant_id, case_id)
  where status = 'requested';
