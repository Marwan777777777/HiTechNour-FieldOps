import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, type Sql } from "@/lib/db";
import { cairoDate } from "@/lib/geo";
import { requireAdmin, requireDesk } from "./admin-guard";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";
import { writeAudit } from "./platform";

export const GRANT_KINDS = [
  "department_assignments_read",
  "hr_staffing_read",
  "contract_presales",
  "contract_installation",
  "contract_status_read",
  "knowledge_review",
] as const;

export type GrantKind = (typeof GRANT_KINDS)[number];

export async function activeGrants(sql: Sql, tenantId: number, userId: string, on = cairoDate()) {
  return sql<{ grant_kind: GrantKind; department_id: number | null }>`
    select grant_kind, department_id from scoped_grants
    where tenant_id = ${tenantId} and user_id = ${userId} and revoked_at is null
      and starts_on <= ${on}::date and (ends_on is null or ends_on >= ${on}::date)`;
}

export function grantCoversDepartment(
  grantDepartmentId: number | null,
  resourceDepartmentId?: number | null,
) {
  if (grantDepartmentId == null) return true;
  if (resourceDepartmentId == null) return false;
  return grantDepartmentId === resourceDepartmentId;
}

export async function hasGrant(
  sql: Sql,
  tenantId: number,
  userId: string,
  kind: GrantKind,
  departmentId?: number | null,
) {
  const grants = await activeGrants(sql, tenantId, userId);
  return grants.some((g) => g.grant_kind === kind && grantCoversDepartment(g.department_id, departmentId));
}

export async function activeGrantHolders(
  sql: Sql,
  tenantId: number,
  kind: GrantKind,
  departmentId?: number | null,
  on = cairoDate(),
) {
  const rows = await sql<{ user_id: string; department_id: number | null }>`
    select distinct g.user_id, g.department_id
    from scoped_grants g
    join profiles p on p.tenant_id = g.tenant_id and p.user_id = g.user_id
    join organizations o on o.id = g.tenant_id
    where g.tenant_id = ${tenantId} and g.grant_kind = ${kind} and g.revoked_at is null
      and g.starts_on <= ${on}::date and (g.ends_on is null or g.ends_on >= ${on}::date)
      and p.active = true and o.status in ('active', 'trial')`;
  return [...new Set(rows.filter((row) => grantCoversDepartment(row.department_id, departmentId)).map((row) => row.user_id))];
}

export const listGrants = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      user_id: string;
      full_name: string;
      grant_kind: string;
      department_id: number | null;
      starts_on: string;
      ends_on: string | null;
      revoked_at: string | null;
    }>`select g.id, g.user_id, p.full_name, g.grant_kind, g.department_id,
        g.starts_on::text as starts_on, g.ends_on::text as ends_on, g.revoked_at::text as revoked_at
      from scoped_grants g
      join profiles p on p.tenant_id = g.tenant_id and p.user_id = g.user_id
      where g.tenant_id = ${context.tenantId}
      order by g.id desc`;
    return { rows };
  });

export const createGrant = createServerFn({ method: "POST" })
  .validator((d: { userId: string; grantKind: GrantKind; departmentId?: number | null; startsOn?: string; endsOn?: string | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    if (data.userId === context.userId) throw new Error("SELF_GRANT");
    if (!GRANT_KINDS.includes(data.grantKind)) throw new Error("UNKNOWN_GRANT");
    const sql = await getSql();
    const [member] = await sql`select user_id from profiles
      where tenant_id = ${context.tenantId} and user_id = ${data.userId} and active = true`;
    if (!member) throw new Error("WORKER_NOT_FOUND");
    if (data.departmentId) {
      const [dept] = await sql`select id from departments
        where tenant_id = ${context.tenantId} and id = ${data.departmentId}`;
      if (!dept) throw new Error("DEPARTMENT_NOT_FOUND");
    }
    const startsOn = data.startsOn && /^\d{4}-\d{2}-\d{2}$/.test(data.startsOn) ? data.startsOn : cairoDate();
    const endsOn = data.endsOn && /^\d{4}-\d{2}-\d{2}$/.test(data.endsOn) ? data.endsOn : null;
    const [row] = await sql<{ id: number }>`
      insert into scoped_grants (tenant_id, user_id, grant_kind, department_id, starts_on, ends_on, created_by)
      values (${context.tenantId}, ${data.userId}, ${data.grantKind}, ${data.departmentId ?? null},
        ${startsOn}::date, ${endsOn}::date, ${context.userId})
      returning id`;
    await writeAudit(sql, context.tenantId, context.userId, "grant_create", "grant", String(row.id), "allowed", data.grantKind);
    return { id: row.id };
  });

export const revokeGrant = createServerFn({ method: "POST" })
  .validator((d: { grantId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const updated = await sql<{ id: number }>`
      update scoped_grants set revoked_at = now()
      where tenant_id = ${context.tenantId} and id = ${data.grantId} and revoked_at is null
      returning id`;
    if (!updated[0]) throw new Error("GRANT_NOT_FOUND");
    await writeAudit(sql, context.tenantId, context.userId, "grant_revoke", "grant", String(data.grantId), "allowed", "");
    return { ok: true };
  });

export const listScopedAssignments = createServerFn({ method: "GET" })
  .validator((d: { from: string; to: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.from) || !/^\d{4}-\d{2}-\d{2}$/.test(data.to)) {
      throw new Error("Invalid date range.");
    }
    const sql = await getSql();
    const actor = await requireActor(sql, context.userId);
    const today = cairoDate();
    if (canSeeAll(actor.role)) {
      const rows = await sql<{
        id: number;
        user_id: string;
        full_name: string;
        site_name: string;
        start_date: string;
        end_date: string;
      }>`select a.id, a.user_id, p.full_name, s.name as site_name,
          a.start_date::text as start_date, a.end_date::text as end_date
        from assignments a
        join profiles p on p.tenant_id = a.tenant_id and p.user_id = a.user_id
        join sites s on s.tenant_id = a.tenant_id and s.id = a.site_id
        where a.tenant_id = ${actor.tenantId}
          and coalesce(a.status, 'published') = 'published'
          and a.end_date >= ${data.from}::date and a.start_date <= ${data.to}::date
        order by a.start_date, p.full_name`;
      return { rows, count: rows.length, scope: "company" as const };
    }
    const grants = await activeGrants(sql, actor.tenantId, actor.userId, today);
    const departmentIds = grants
      .filter((g) => g.grant_kind === "department_assignments_read" && g.department_id != null)
      .map((g) => g.department_id as number);
    if (departmentIds.length === 0) return { rows: [], count: 0, scope: "none" as const };
    const members = await sql<{ user_id: string; department_id: number }>`
      select user_id, department_id from department_members
      where tenant_id = ${actor.tenantId}
        and starts_on <= ${today}::date and (ends_on is null or ends_on >= ${today}::date)`;
    const allowed = new Set(
      members.filter((m) => departmentIds.includes(m.department_id)).map((m) => m.user_id),
    );
    const published = await sql<{
      id: number;
      user_id: string;
      full_name: string;
      site_name: string;
      start_date: string;
      end_date: string;
    }>`select a.id, a.user_id, p.full_name, s.name as site_name,
        a.start_date::text as start_date, a.end_date::text as end_date
      from assignments a
      join profiles p on p.tenant_id = a.tenant_id and p.user_id = a.user_id
      join sites s on s.tenant_id = a.tenant_id and s.id = a.site_id
      where a.tenant_id = ${actor.tenantId}
        and coalesce(a.status, 'published') = 'published'
        and a.end_date >= ${data.from}::date and a.start_date <= ${data.to}::date
      order by a.start_date, p.full_name`;
    const rows = published.filter((row) => allowed.has(row.user_id));
    return { rows, count: rows.length, scope: "departments" as const };
  });
