-- Preserve the existing access flag. Inactive legacy rows have no reliable
-- registration or employment history from which to infer a specific state.
alter table profiles add column account_state text;
update profiles set account_state = case when active then 'active' else 'review' end;

alter table profiles
  alter column account_state set not null,
  add constraint profiles_account_state_check check (
    account_state in ('pending', 'active', 'suspended', 'archived', 'rejected', 'review')
    and active = (account_state = 'active')
  );

-- Older insert paths omit the state. Never interpret an inactive insert as
-- a registration. Updates must change both fields together.
create function htn_initial_account_state() returns trigger language plpgsql as $$
begin
  if new.account_state is null then
    new.account_state := case when new.active then 'active' else 'review' end;
  end if;
  return new;
end $$;
create trigger htn_initial_account_state before insert on profiles
  for each row execute function htn_initial_account_state();
