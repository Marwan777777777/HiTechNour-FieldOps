import type { Sql } from "../db.ts";
import { assertAdmin, requireActor } from "./tenant.ts";

export async function adminTenant(sql: Sql, userId: string) {
  const actor = await requireActor(sql, userId);
  assertAdmin(actor);
  return actor.tenantId;
}

export async function requireMember(sql: Sql, tenantId: number, userId: string) {
  const [member] = await sql`select user_id from profiles
    where tenant_id = ${tenantId} and user_id = ${userId}`;
  if (!member) throw new Error("WORKER_NOT_FOUND");
}

export async function requireActiveMember(sql: Sql, tenantId: number, userId: string) {
  const [member] = await sql`select active from profiles
    where tenant_id = ${tenantId} and user_id = ${userId} for update`;
  if (!member) throw new Error("WORKER_NOT_FOUND");
  if (!member.active) throw new Error("EMPLOYEE_INACTIVE");
}

export async function requireSite(sql: Sql, tenantId: number, siteId: number) {
  const [site] = await sql`select id from sites where tenant_id = ${tenantId} and id = ${siteId}`;
  if (!site) throw new Error("SITE_NOT_FOUND");
}

export function denySelfApproval(actorId: string, subjectId: string) {
  if (actorId === subjectId) throw new Error("SELF_APPROVAL");
}

// Must run inside the mutation transaction. Serialize changes to the admin
// roster, then re-read the caller in case a competing admin just demoted them.
export async function lockAdminTarget(tx: Sql, caller: string, tenantId: number, target: string) {
  await tx`select id from organizations where id = ${tenantId} for update`;
  if ((await adminTenant(tx, caller)) !== tenantId) throw new Error("FORBIDDEN");
  const [row] = await tx`select user_id from profiles
    where tenant_id = ${tenantId} and user_id = ${target} for update`;
  if (!row) throw new Error("WORKER_NOT_FOUND");
}

// Only the disposable embedded development environment supports first-login setup.
export async function bootstrapLocalAdmin(
  tx: Sql,
  userId: string,
  data: { name?: string; email?: string; deviceId?: string },
) {
  const [org] = await tx`select id from organizations
    where id = 1 and status in ('active', 'trial') for update`;
  if (!org) throw new Error("TENANT_SUSPENDED");
  const name = (data.name || data.email || "Admin").slice(0, 80);
  const username = (data.email ?? name).split("@")[0].slice(0, 40);
  await tx`insert into profiles (user_id, tenant_id, email, username, full_name, role, device_id, device_approved)
    select ${userId}, 1, ${data.email ?? null}, ${username}, ${name}, 'admin', ${data.deviceId ?? null}, true
    where not exists (select 1 from profiles)
    on conflict (user_id) do nothing`;
  await requireMember(tx, 1, userId);
}
