-- Existing accounts keep their current passwords. New invitations and
-- administrator recovery issue a temporary secret that must be replaced
-- by the account holder before field or admin work continues.
alter table profiles
  add column must_change_password boolean not null default false;
