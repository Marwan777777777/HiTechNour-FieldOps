-- CEO is a company-wide read role. Existing admin and employee rows stay valid.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles
  add constraint profiles_role_check check (role in ('admin', 'employee', 'ceo'));
