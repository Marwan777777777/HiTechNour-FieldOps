import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { cairoDate } from "@/lib/geo";
import { requireAdmin, requireDesk } from "./admin-guard";
import { requireActiveMember } from "./access";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";
import { writeAudit } from "./platform";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function nameOf(value: string) {
  const name = value.trim();
  if (name.length < 1 || name.length > 80) throw new Error("INVALID_NAME");
  return name;
}

function dayOf(value: string | undefined, fallback: string) {
  const day = value?.trim() || fallback;
  if (!DATE.test(day)) throw new Error("INVALID_DATE");
  return day;
}

async function overlap(
  sql: Sql,
  table: "department_members" | "team_members",
  tenantId: number,
  parentCol: "department_id" | "team_id",
  parentId: number,
  userId: string,
  startsOn: string,
  endsOn: string | null,
) {
  const rows = await sql.query<{ id: number }>(
    `select id from ${table}
     where tenant_id = $1 and ${parentCol} = $2 and user_id = $3
       and starts_on <= coalesce($5::date, 'infinity'::date)
       and coalesce(ends_on, 'infinity'::date) >= $4::date`,
    [tenantId, parentId, userId, startsOn, endsOn],
  );
  if (rows[0]) throw new Error("OVERLAPPING_MEMBERSHIP");
}

async function reportingCycle(sql: Sql, tenantId: number, managerId: string, memberId: string, on: string) {
  if (managerId === memberId) throw new Error("REPORTING_CYCLE");
  let current = managerId;
  const seen = new Set<string>([memberId]);
  for (let i = 0; i < 50; i += 1) {
    if (seen.has(current)) throw new Error("REPORTING_CYCLE");
    seen.add(current);
    const [row] = await sql<{ manager_id: string }>`
      select manager_id from reporting_lines
      where tenant_id = ${tenantId} and member_id = ${current}
        and starts_on <= ${on}::date
        and (ends_on is null or ends_on >= ${on}::date)
      order by starts_on desc limit 1`;
    if (!row) return;
    current = row.manager_id;
  }
  throw new Error("REPORTING_CYCLE");
}

export const listOrgDirectory = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const today = cairoDate();
    const departments = await sql<{
      id: number;
      name: string;
      archived_at: string | null;
    }>`select id, name, archived_at::text as archived_at from departments
      where tenant_id = ${context.tenantId} order by name`;
    const teams = await sql<{
      id: number;
      name: string;
      department_id: number | null;
      archived_at: string | null;
    }>`select id, name, department_id, archived_at::text as archived_at from teams
      where tenant_id = ${context.tenantId} order by name`;
    const departmentMembers = await sql<{
      id: number;
      department_id: number;
      user_id: string;
      full_name: string;
      starts_on: string;
      ends_on: string | null;
      is_primary: boolean;
    }>`select m.id, m.department_id, m.user_id, p.full_name,
        m.starts_on::text as starts_on, m.ends_on::text as ends_on, m.is_primary
      from department_members m
      join profiles p on p.tenant_id = m.tenant_id and p.user_id = m.user_id
      where m.tenant_id = ${context.tenantId}
      order by p.full_name, m.starts_on`;
    const teamMembers = await sql<{
      id: number;
      team_id: number;
      user_id: string;
      full_name: string;
      starts_on: string;
      ends_on: string | null;
    }>`select m.id, m.team_id, m.user_id, p.full_name,
        m.starts_on::text as starts_on, m.ends_on::text as ends_on
      from team_members m
      join profiles p on p.tenant_id = m.tenant_id and p.user_id = m.user_id
      where m.tenant_id = ${context.tenantId}
      order by p.full_name, m.starts_on`;
    const reporting = await sql<{
      id: number;
      manager_id: string;
      manager_name: string;
      member_id: string;
      member_name: string;
      starts_on: string;
      ends_on: string | null;
    }>`select r.id, r.manager_id, mgr.full_name as manager_name, r.member_id, mem.full_name as member_name,
        r.starts_on::text as starts_on, r.ends_on::text as ends_on
      from reporting_lines r
      join profiles mgr on mgr.tenant_id = r.tenant_id and mgr.user_id = r.manager_id
      join profiles mem on mem.tenant_id = r.tenant_id and mem.user_id = r.member_id
      where r.tenant_id = ${context.tenantId}
      order by mem.full_name`;
    const unmatched = await sql<{ user_id: string; full_name: string }>`
      select p.user_id, p.full_name from profiles p
      where p.tenant_id = ${context.tenantId} and p.active = true
        and not exists (
          select 1 from department_members m
          where m.tenant_id = p.tenant_id and m.user_id = p.user_id
            and m.starts_on <= ${today}::date
            and (m.ends_on is null or m.ends_on >= ${today}::date)
        )
      order by p.full_name`;
    return { departments, teams, departmentMembers, teamMembers, reporting, unmatched, today };
  });

export const createDepartment = createServerFn({ method: "POST" })
  .validator((d: { name: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const name = nameOf(data.name);
    const sql = await getSql();
    const [row] = await sql<{ id: number }>`
      insert into departments (tenant_id, name) values (${context.tenantId}, ${name}) returning id`;
    await writeAudit(sql, context.tenantId, context.userId, "department_create", "department", String(row.id), "allowed", name);
    return { id: row.id };
  });

export const createTeam = createServerFn({ method: "POST" })
  .validator((d: { name: string; departmentId?: number | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const name = nameOf(data.name);
    const sql = await getSql();
    if (data.departmentId) {
      const [dept] = await sql`select id from departments
        where tenant_id = ${context.tenantId} and id = ${data.departmentId} and archived_at is null`;
      if (!dept) throw new Error("DEPARTMENT_NOT_FOUND");
    }
    const [row] = await sql<{ id: number }>`
      insert into teams (tenant_id, name, department_id)
      values (${context.tenantId}, ${name}, ${data.departmentId ?? null}) returning id`;
    await writeAudit(sql, context.tenantId, context.userId, "team_create", "team", String(row.id), "allowed", name);
    return { id: row.id };
  });

export const addDepartmentMember = createServerFn({ method: "POST" })
  .validator((d: { departmentId: number; userId: string; startsOn?: string; endsOn?: string | null; primary?: boolean }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const startsOn = dayOf(data.startsOn, cairoDate());
    const endsOn = data.endsOn ? dayOf(data.endsOn, data.endsOn) : null;
    return withTransaction(async (sql) => {
      await requireActiveMember(sql, context.tenantId, data.userId);
      const [dept] = await sql`select id from departments
        where tenant_id = ${context.tenantId} and id = ${data.departmentId} and archived_at is null`;
      if (!dept) throw new Error("DEPARTMENT_NOT_FOUND");
      await overlap(sql, "department_members", context.tenantId, "department_id", data.departmentId, data.userId, startsOn, endsOn);
      if (data.primary) {
        await sql`update department_members set is_primary = false
          where tenant_id = ${context.tenantId} and user_id = ${data.userId} and is_primary = true
            and (ends_on is null or ends_on >= ${startsOn}::date)`;
      }
      const [row] = await sql<{ id: number }>`
        insert into department_members (tenant_id, department_id, user_id, starts_on, ends_on, is_primary)
        values (${context.tenantId}, ${data.departmentId}, ${data.userId}, ${startsOn}::date, ${endsOn}::date, ${data.primary === true})
        returning id`;
      await writeAudit(sql, context.tenantId, context.userId, "department_member_add", "department", String(data.departmentId), "allowed", data.userId);
      return { id: row.id };
    });
  });

export const addTeamMember = createServerFn({ method: "POST" })
  .validator((d: { teamId: number; userId: string; startsOn?: string; endsOn?: string | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const startsOn = dayOf(data.startsOn, cairoDate());
    const endsOn = data.endsOn ? dayOf(data.endsOn, data.endsOn) : null;
    return withTransaction(async (sql) => {
      await requireActiveMember(sql, context.tenantId, data.userId);
      const [team] = await sql`select id from teams
        where tenant_id = ${context.tenantId} and id = ${data.teamId} and archived_at is null`;
      if (!team) throw new Error("TEAM_NOT_FOUND");
      await overlap(sql, "team_members", context.tenantId, "team_id", data.teamId, data.userId, startsOn, endsOn);
      const [row] = await sql<{ id: number }>`
        insert into team_members (tenant_id, team_id, user_id, starts_on, ends_on)
        values (${context.tenantId}, ${data.teamId}, ${data.userId}, ${startsOn}::date, ${endsOn}::date)
        returning id`;
      await writeAudit(sql, context.tenantId, context.userId, "team_member_add", "team", String(data.teamId), "allowed", data.userId);
      return { id: row.id };
    });
  });

export const addReportingLine = createServerFn({ method: "POST" })
  .validator((d: { managerId: string; memberId: string; startsOn?: string; endsOn?: string | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const startsOn = dayOf(data.startsOn, cairoDate());
    const endsOn = data.endsOn ? dayOf(data.endsOn, data.endsOn) : null;
    return withTransaction(async (sql) => {
      await requireActiveMember(sql, context.tenantId, data.managerId);
      await requireActiveMember(sql, context.tenantId, data.memberId);
      await reportingCycle(sql, context.tenantId, data.managerId, data.memberId, startsOn);
      const [row] = await sql<{ id: number }>`
        insert into reporting_lines (tenant_id, manager_id, member_id, starts_on, ends_on)
        values (${context.tenantId}, ${data.managerId}, ${data.memberId}, ${startsOn}::date, ${endsOn}::date)
        returning id`;
      await writeAudit(sql, context.tenantId, context.userId, "reporting_add", "profile", data.memberId, "allowed", data.managerId);
      return { id: row.id };
    });
  });

export const previewDepartmentArchive = createServerFn({ method: "GET" })
  .validator((d: { departmentId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const today = cairoDate();
    const [dept] = await sql<{ id: number; name: string; archived_at: string | null }>`
      select id, name, archived_at::text as archived_at from departments
      where tenant_id = ${context.tenantId} and id = ${data.departmentId}`;
    if (!dept) throw new Error("DEPARTMENT_NOT_FOUND");
    const members = await sql<{ user_id: string; full_name: string }>`
      select m.user_id, p.full_name from department_members m
      join profiles p on p.tenant_id = m.tenant_id and p.user_id = m.user_id
      where m.tenant_id = ${context.tenantId} and m.department_id = ${data.departmentId}
        and m.starts_on <= ${today}::date and (m.ends_on is null or m.ends_on >= ${today}::date)
      order by p.full_name`;
    const grants = await sql<{ c: number }>`
      select count(*)::int as c from scoped_grants
      where tenant_id = ${context.tenantId} and department_id = ${data.departmentId} and revoked_at is null`;
    return { department: dept, members, openGrants: grants[0]?.c ?? 0 };
  });

export const archiveDepartment = createServerFn({ method: "POST" })
  .validator((d: { departmentId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const updated = await sql<{ id: number }>`
      update departments set archived_at = now()
      where tenant_id = ${context.tenantId} and id = ${data.departmentId} and archived_at is null
      returning id`;
    if (!updated[0]) throw new Error("DEPARTMENT_NOT_FOUND");
    await writeAudit(sql, context.tenantId, context.userId, "department_archive", "department", String(data.departmentId), "allowed", "");
    return { ok: true };
  });

export const restoreDepartment = createServerFn({ method: "POST" })
  .validator((d: { departmentId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const updated = await sql<{ id: number }>`
      update departments set archived_at = null
      where tenant_id = ${context.tenantId} and id = ${data.departmentId} and archived_at is not null
      returning id`;
    if (!updated[0]) throw new Error("DEPARTMENT_NOT_FOUND");
    await writeAudit(sql, context.tenantId, context.userId, "department_restore", "department", String(data.departmentId), "allowed", "");
    return { ok: true };
  });

export async function currentDepartmentIds(sql: Sql, tenantId: number, userId: string, on: string) {
  const rows = await sql<{ department_id: number }>`
    select department_id from department_members
    where tenant_id = ${tenantId} and user_id = ${userId}
      and starts_on <= ${on}::date and (ends_on is null or ends_on >= ${on}::date)`;
  return rows.map((r) => r.department_id);
}

export async function actorCanSeeDirectory(sql: Sql, userId: string) {
  const actor = await requireActor(sql, userId);
  return canSeeAll(actor.role);
}
