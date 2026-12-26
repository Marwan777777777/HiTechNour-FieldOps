-- Distinguish a historical missed punch from a live GPS review request.
alter table attendance_requests
  drop constraint if exists attendance_requests_request_kind_check;

alter table attendance_requests
  add constraint attendance_requests_request_kind_check
  check (request_kind in ('rejected_punch', 'review_request', 'missed_punch'));
