import { requireActiveMember, lockAdminTarget, requireSite, adminTenant, denySelfApproval } from "./access.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware, sessionMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { cairoDate } from "@/lib/geo";
import { requireAdmin, requireDesk } from "./admin-guard";
import { requireActor } from "./tenant.ts";
import { isAppRole, isPrivilegedRole, type Role } from "./types.ts";
import { writeAudit } from "./platform.ts";

const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

function temporaryPassword() {
  return Array.from(randomBytes(12), (byte) => TEMP_PASSWORD_ALPHABET[byte % TEMP_PASSWORD_ALPHABET.length]).join("");
}

function rejectChosenPassword(password: unknown) {
  if (password !== undefined && password !== null && password !== "") {
    throw new Error("PASSWORD_NOT_ACCEPTED");
  }
}

export const createWorker = createServerFn({ method: "POST" })
  .validator(
    (d: {
      username: string;
      password?: string;
      fullName: string;
      phone?: string;
      role?: Role;
      pendingApproval?: boolean;
    }) => d,
  )
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const admin = await requireAdmin(context.userId);
    const username = data.username.trim();
    const fullName = data.fullName.trim();
    rejectChosenPassword(data.password);
    if (!username || !fullName) throw new Error("Username and full name are required.");
    const requested = isAppRole(data.role) ? data.role : "employee";
    const privileged = isPrivilegedRole(requested);
    const role = privileged ? "employee" : requested;
    const pending = data.pendingApproval === true;
    if (pending && requested !== "employee") throw new Error("INVALID_ACCOUNT_TRANSITION");
    const password = temporaryPassword();
    const hash = await hashPassword(password);
    return withTransaction(async (sql) => {
      if (await adminTenant(sql, context.userId) !== admin.tenant_id) throw new Error("FORBIDDEN");
      const [org] = await sql<{ slug: string }>`select slug from organizations where id = ${admin.tenant_id}`;
      const local = username.trim().toLowerCase();
      const email = local.includes("@")
        ? local
        : admin.tenant_id === 1
          ? `${local}@hitechnour.local`
          : `${local}@${org?.slug ?? "tenant"}.local`;
      const takenName = await sql<{ user_id: string }>`
        select user_id from profiles
        where tenant_id = ${admin.tenant_id} and lower(trim(username)) = ${local}`;
      if (takenName[0]) throw new Error("That username is already taken.");
      const taken = await sql<{ id: string }>`select id from "user" where email = ${email}`;
      if (taken[0]) throw new Error("That username is already taken.");
      const id = randomUUID();
      await sql`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
        values (${id}, ${fullName}, ${email}, ${true}, now(), now())`;
      await sql`insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
        values (${randomUUID()}, ${id}, ${"credential"}, ${id}, ${hash}, now(), now())`;
      // New accounts always join the creating admin's organization.
      await sql`insert into profiles (
          user_id, email, username, full_name, phone, role, active, account_state, device_approved, tenant_id
        ) values (
          ${id}, ${email}, ${username.slice(0, 40)}, ${fullName}, ${data.phone?.trim() || null},
          ${role}, ${!pending}, ${pending ? "pending" : "active"}, ${true}, ${admin.tenant_id}
        )`;
      await sql`update profiles set must_change_password = true
        where tenant_id = ${admin.tenant_id} and user_id = ${id}`;
      await sql`insert into activity_logs (user_id, kind, detail)
        values (${context.userId}, ${"create_user"}, ${username})`;
      let privilegeRequestId: number | null = null;
      if (privileged) {
        const [created] = await sql<{ role: string; token_version: number }>`
          select role, token_version from profiles
          where tenant_id = ${admin.tenant_id} and user_id = ${id}`;
        const [request] = await sql<{ id: number }>`
          insert into privilege_requests (
            tenant_id, target_user_id, requested_role, requested_by, target_role, target_token_version
          )
          values (
            ${admin.tenant_id}, ${id}, ${requested}, ${context.userId},
            ${created?.role ?? "employee"}, ${created?.token_version ?? 0}
          )
          returning id`;
        privilegeRequestId = request.id;
        await writeAudit(sql, admin.tenant_id, context.userId, "privilege_request", "profile", id, "allowed", requested);
      }
      return { ok: true, userId: id, temporaryPassword: password, privilegeRequestId };
    });
  });

export const resetWorkerPassword = createServerFn({ method: "POST" })
  .validator((d: { userId: string; newPassword?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    return withTransaction(async (sql) => {
      await lockAdminTarget(sql, context.userId, context.tenantId, data.userId);
      rejectChosenPassword(data.newPassword);
      const [target] = await sql<{ role: string }>`
        select role from profiles where tenant_id = ${context.tenantId} and user_id = ${data.userId}`;
      if (target?.role === "admin" || target?.role === "ceo") throw new Error("PRIVILEGED_ACCOUNT_RESET");
      const password = temporaryPassword();
      const hash = await hashPassword(password);
      const updated = await sql<{ id: string }>`
        update "account" set password = ${hash}, "updatedAt" = now()
        where "userId" = ${data.userId} and "providerId" = 'credential'
        returning id`;
      if (!updated[0]) {
        await sql`insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
          values (${randomUUID()}, ${data.userId}, ${"credential"}, ${data.userId}, ${hash}, now(), now())`;
      }
      await sql`update profiles set token_version = token_version + 1, must_change_password = true
        where tenant_id = ${context.tenantId} and user_id = ${data.userId}`;
      await sql`delete from "session" where "userId" = ${data.userId}`;
      await sql`insert into activity_logs (user_id, kind, detail)
        values (${context.userId}, ${"reset_password"}, ${data.userId})`;
      return { ok: true, temporaryPassword: password };
    });
  });

export const changeOwnPassword = createServerFn({ method: "POST" })
  .validator((d: { currentPassword: string; newPassword: string }) => d)
  .middleware([sessionMiddleware])
  .handler(async ({ context, data }) => {
    if (data.newPassword.length < 8) throw new Error("Password must be at least 8 characters.");
    if (data.currentPassword === data.newPassword) throw new Error("PASSWORD_UNCHANGED");
    return withTransaction(async (sql) => {
      const actor = await requireActor(sql, context.userId, { allowPasswordChange: true });
      const [account] = await sql<{ password: string | null }>`
        select password from "account"
        where "userId" = ${actor.userId} and "providerId" = 'credential'`;
      if (!account?.password) throw new Error("PASSWORD_UNAVAILABLE");
      const matches = await verifyPassword({ hash: account.password, password: data.currentPassword });
      if (!matches) throw new Error("PASSWORD_MISMATCH");
      const hash = await hashPassword(data.newPassword);
      await sql`update "account" set password = ${hash}, "updatedAt" = now()
        where "userId" = ${actor.userId} and "providerId" = 'credential'`;
      await sql`update profiles set must_change_password = false, token_version = token_version + 1
        where tenant_id = ${actor.tenantId} and user_id = ${actor.userId}`;
      await sql`insert into activity_logs (tenant_id, user_id, kind, detail)
        values (${actor.tenantId}, ${actor.userId}, ${"password_changed"}, ${actor.userId})`;
      return { ok: true };
    });
  });

export const setWorkerRole = createServerFn({ method: "POST" })
  .validator((d: { userId: string; role: Role; title?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    if (!isAppRole(data.role)) throw new Error("UNKNOWN_ROLE");
    if (data.userId === context.userId && data.role !== "admin") {
      throw new Error("You cannot demote yourself.");
    }
    return withTransaction(async (sql) => {
      await lockAdminTarget(sql, context.userId, context.tenantId, data.userId);
      await requireActiveMember(sql, context.tenantId, data.userId);
      const [target] = await sql<{ role: string; token_version: number }>`
        select role, token_version from profiles where tenant_id = ${context.tenantId} and user_id = ${data.userId}`;
      if (target?.role === "admin" && data.role !== "admin") {
        const admins = await sql<{ c: number }>`
          select count(*)::int as c from profiles where tenant_id = ${context.tenantId} and role = 'admin' and active = true`;
        if ((admins[0]?.c ?? 0) <= 1) throw new Error("Cannot demote the last admin.");
      }
      if (isPrivilegedRole(data.role) && target?.role !== data.role) {
        const [existing] = await sql<{ id: number; requested_role: string }>`
          select id, requested_role from privilege_requests
          where tenant_id = ${context.tenantId} and target_user_id = ${data.userId} and status = 'pending'`;
        if (existing) {
          if (existing.requested_role !== data.role) throw new Error("PENDING_EXISTS");
          return { ok: true, pending: true, privilegeRequestId: existing.id };
        }
        const [request] = await sql<{ id: number }>`
          insert into privilege_requests (
            tenant_id, target_user_id, requested_role, requested_by, target_role, target_token_version
          )
          values (
            ${context.tenantId}, ${data.userId}, ${data.role}, ${context.userId},
            ${target?.role ?? "employee"}, ${target?.token_version ?? 0}
          )
          returning id`;
        await writeAudit(sql, context.tenantId, context.userId, "privilege_request", "profile", data.userId, "allowed", data.role);
        return { ok: true, pending: true, privilegeRequestId: request.id };
      }
      await sql`update profiles set role = ${data.role},
          title = case when ${data.title !== undefined} then ${data.title ?? null} else title end,
          token_version = token_version + 1
        where tenant_id = ${context.tenantId} and user_id = ${data.userId}`;
      await sql`insert into activity_logs (user_id, kind, detail)
        values (${context.userId}, ${"set_role"}, ${`${data.userId}:${data.role}`})`;
      return { ok: true, pending: false, privilegeRequestId: null };
    });
  });

async function hasPromotionAuthority(sql: import("../db").Sql, tenantId: number, userId: string) {
  const [grant] = await sql`
    select a.user_id from admin_promotion_authority a
    join profiles p on p.tenant_id = a.tenant_id and p.user_id = a.user_id
    where a.tenant_id = ${tenantId} and a.user_id = ${userId}
      and p.active and p.role = 'admin'`;
  return !!grant;
}

export const listPrivilegeRequests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      target_user_id: string;
      full_name: string;
      requested_role: string;
      requested_by: string;
      status: string;
    }>`select r.id, r.target_user_id, p.full_name, r.requested_role, r.requested_by, r.status
      from privilege_requests r
      join profiles p on p.tenant_id = r.tenant_id and p.user_id = r.target_user_id
      where r.tenant_id = ${context.tenantId}
      order by r.id desc`;
    const authority = await hasPromotionAuthority(sql, context.tenantId, context.userId);
    return { rows: rows.map(row => ({
      ...row,
      canConfirmOwn: authority && row.requested_role === "admin" &&
        row.requested_by === context.userId && row.target_user_id !== context.userId,
    })) };
  });

export const decidePrivilegeRequest = createServerFn({ method: "POST" })
  .validator((d: { requestId: number; decision: "approved" | "rejected" }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    if (data.decision !== "approved" && data.decision !== "rejected") throw new Error("INVALID_DECISION");
    return withTransaction(async (sql) => {
      const [request] = await sql<{
        id: number;
        target_user_id: string;
        requested_role: Role;
        requested_by: string;
        status: string;
        target_role: string | null;
        target_token_version: number | null;
      }>`select id, target_user_id, requested_role, requested_by, status, target_role, target_token_version
        from privilege_requests
        where tenant_id = ${context.tenantId} and id = ${data.requestId} for update`;
      if (!request) throw new Error("NOT_FOUND");
      if (request.status !== "pending") throw new Error("ALREADY_DECIDED");
      denySelfApproval(context.userId, request.target_user_id);
      await lockAdminTarget(sql, context.userId, context.tenantId, request.target_user_id);
      const ownRequest = context.userId === request.requested_by;
      if (ownRequest && (request.requested_role !== "admin" || data.decision !== "approved" ||
        !(await hasPromotionAuthority(sql, context.tenantId, context.userId)))) {
        throw new Error("SELF_APPROVAL");
      }
      const [current] = await sql<{ role: string; token_version: number; active: boolean }>`
        select role, token_version, active from profiles
        where tenant_id = ${context.tenantId} and user_id = ${request.target_user_id} for update`;
      if (!current) throw new Error("WORKER_NOT_FOUND");
      if (
        request.target_role != null &&
        (current.role !== request.target_role || current.token_version !== request.target_token_version)
      ) {
        throw new Error("STALE_PRIVILEGE");
      }
      if (data.decision === "approved") {
        await requireActiveMember(sql, context.tenantId, request.target_user_id);
        await sql`update profiles set role = ${request.requested_role}, token_version = token_version + 1
          where tenant_id = ${context.tenantId} and user_id = ${request.target_user_id}`;
        await sql`insert into activity_logs (user_id, kind, detail)
          values (${context.userId}, ${"set_role"}, ${`${request.target_user_id}:${request.requested_role}`})`;
      }
      await sql`update privilege_requests
        set status = ${data.decision}, decided_by = ${context.userId}, decided_at = now()
        where tenant_id = ${context.tenantId} and id = ${request.id}`;
      await writeAudit(sql, context.tenantId, context.userId, "privilege_decide", "privilege_request", String(request.id), "allowed",
        ownRequest ? "approved_by_designated_admin" : data.decision);
      return { ok: true };
    });
  });

export const teamRoster = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const today = cairoDate();
    const workers = await sql<{
      user_id: string;
      full_name: string;
      title: string | null;
      username: string | null;
    }>`
      select user_id, full_name, title, username from profiles
      where tenant_id = ${context.tenantId} and role in ('employee', 'manager', 'senior') and active = true
      order by full_name`;
    const assigns = await sql<{ user_id: string; site_name: string }>`
      select a.user_id, s.name as site_name
      from assignments a join sites s on s.id = a.site_id
      where a.tenant_id = ${context.tenantId} and a.start_date <= ${today}::date and a.end_date >= ${today}::date`;
    const skills = await sql<{ user_id: string; name: string; level: number }>`
      select ws.user_id, s.name, ws.level
      from worker_skills ws join skills s on s.id = ws.skill_id
      join profiles p on p.user_id = ws.user_id where p.tenant_id = ${context.tenantId}
      order by ws.level desc`;
    const monthStart = `${today.slice(0, 7)}-01`;
    const attendance = await sql<{ user_id: string; days: number }>`
      select user_id, count(distinct (created_at at time zone 'Africa/Cairo')::date)::int as days
      from checkins
      where tenant_id = ${context.tenantId} and type = 'check_in' and created_at >= ${monthStart}::date
      group by user_id`;
    const siteByUser = new Map(assigns.map((a) => [a.user_id, a.site_name]));
    const skillsByUser = new Map<string, { name: string; level: number }[]>();
    for (const s of skills) {
      const list = skillsByUser.get(s.user_id) ?? [];
      list.push({ name: s.name, level: s.level });
      skillsByUser.set(s.user_id, list);
    }
    const lastPunches = await sql<{
      user_id: string;
      type: string;
      created_at: string;
      distance_meters: number;
      site_name: string;
    }>`
      select distinct on (c.user_id, c.type)
        c.user_id, c.type, c.created_at::text as created_at, c.distance_meters, s.name as site_name
      from checkins c
      join sites s on s.id = c.site_id
      where c.tenant_id = ${context.tenantId} and (c.created_at at time zone 'Africa/Cairo')::date = ${today}::date
      order by c.user_id, c.type, c.created_at desc`;
    const lastByUser = new Map<string, { in?: (typeof lastPunches)[0]; out?: (typeof lastPunches)[0] }>();
    for (const row of lastPunches) {
      const cur = lastByUser.get(row.user_id) ?? {};
      if (row.type === "check_in") cur.in = row;
      if (row.type === "check_out") cur.out = row;
      lastByUser.set(row.user_id, cur);
    }
    const daysByUser = new Map(attendance.map((a) => [a.user_id, a.days]));
    const daysInMonth = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
    const grouped: Record<string, {
      user_id: string;
      full_name: string;
      title: string | null;
      skills: { name: string; level: number }[];
      attendancePct: number;
      lastInAt: string | null;
      lastInMeters: number | null;
      lastInSite: string | null;
      lastOutAt: string | null;
      lastOutMeters: number | null;
      lastOutSite: string | null;
    }[]> = {};
    for (const w of workers) {
      const site = siteByUser.get(w.user_id) ?? "Unassigned";
      if (!grouped[site]) grouped[site] = [];
      const last = lastByUser.get(w.user_id);
      grouped[site].push({
        user_id: w.user_id,
        full_name: w.full_name,
        title: w.title,
        skills: skillsByUser.get(w.user_id) ?? [],
        attendancePct: Math.round(((daysByUser.get(w.user_id) ?? 0) / daysInMonth) * 100),
        lastInAt: last?.in?.created_at ?? null,
        lastInMeters: last?.in?.distance_meters ?? null,
        lastInSite: last?.in?.site_name ?? null,
        lastOutAt: last?.out?.created_at ?? null,
        lastOutMeters: last?.out?.distance_meters ?? null,
        lastOutSite: last?.out?.site_name ?? null,
      });
    }
    return {
      today,
      groups: Object.entries(grouped).map(([siteName, members]) => ({ siteName, members })),
    };
  });

export const setSiteSkillNeed = createServerFn({ method: "POST" })
  .validator((d: { siteId: number; skillId: number; workersNeeded: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const needed = Math.max(0, Math.floor(data.workersNeeded));
    const sql = await getSql();
    await requireSite(sql, context.tenantId, data.siteId);
    if (needed === 0) {
      await sql`delete from site_skill_requirements
        where site_id = ${data.siteId} and skill_id = ${data.skillId}`;
    } else {
      await sql`
        insert into site_skill_requirements (site_id, skill_id, workers_needed)
        values (${data.siteId}, ${data.skillId}, ${needed})
        on conflict (site_id, skill_id) do update set workers_needed = ${needed}`;
    }
    return { ok: true };
  });

export const skillCoverage = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const today = cairoDate();
    const rows = await sql<{
      site_id: number;
      site_name: string;
      skill_id: number;
      skill_name: string;
      workers_needed: number;
      covered: number;
    }>`
      select r.site_id, s.name as site_name, r.skill_id, k.name as skill_name, r.workers_needed,
             (
               select count(*)::int
               from assignments a
               join worker_skills ws
                 on ws.user_id = a.user_id and ws.skill_id = r.skill_id and ws.level >= 3
               where a.site_id = r.site_id
                 and a.start_date <= ${today}::date
                 and a.end_date >= ${today}::date
             ) as covered
      from site_skill_requirements r
      join sites s on s.id = r.site_id
      join skills k on k.id = r.skill_id
      where s.tenant_id = ${context.tenantId}
      order by s.name, k.name`;
    return { rows };
  });
