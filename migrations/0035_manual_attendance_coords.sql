-- Manual attendance may omit device GPS. Geofenced punches still require coordinates in application code.
alter table checkins
  alter column lat drop not null;

alter table checkins
  alter column lng drop not null;
