-- A single designated administrator may confirm their own requests to promote
-- OTHER people to administrator. No CEO, self-target or other approval rights.
create table admin_promotion_authority (
  tenant_id integer primary key,
  user_id text not null,
  granted_at timestamptz not null default now(),
  foreign key (tenant_id, user_id) references profiles(tenant_id, user_id)
);

-- Resolve the existing HiTechNour administrator once. The digest avoids printing
-- the login in this public repository. Authorization uses the stored profile ID.
-- No matching active admin means no grant. Later signups cannot claim it.
insert into admin_promotion_authority (tenant_id, user_id)
select tenant_id, user_id from profiles
where tenant_id = 1 and active and role = 'admin'
  and encode(sha256(convert_to(lower(trim(username)), 'UTF8')), 'hex')
    = 'eede17bb5234c05344dae6ee01978221631bd0ed509cf2e2e3b54c502b6bd4e1';
