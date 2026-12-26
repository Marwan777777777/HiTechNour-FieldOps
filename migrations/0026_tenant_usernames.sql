-- F07: usernames are unique inside one organization. Existing credentials stay.
create unique index if not exists profiles_tenant_username_uidx
  on profiles (tenant_id, lower(trim(username)))
  where username is not null and length(trim(username)) > 0;
