import type { Attempt, Receipt } from "../offline-queue.ts";
import type { CheckinPayload } from "./checkin-engine.ts";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware, sessionMiddleware } from "../auth/middleware.ts";
import { getSql, dbSource, withTransaction } from "../db.ts";
import { cairoDate, PAYROLL_CAP_HOURS } from "../geo.ts";
import { FieldError, processCheckin } from "./checkin-engine.ts";
import { getDailyHours, getMonthlyAttendance } from "./attendance.ts";
import { requireActor } from "./tenant.ts";
import { canSeeAll } from "./types.ts";
import { bootstrapLocalAdmin, requireSite } from "./access.ts";
import { notifyAndPush } from "./notify.ts";
import { loadTodayPunches } from "./today-punches.ts";
import type { AssignmentRow, AttendanceRequestRow, Profile, Site, TimelineEvent } from "./types.ts";

export type { Profile, Site, TimelineEvent, AssignmentRow, AttendanceRequestRow };

import {
  ensureSql,
  executeLogRejectedPunch,
  executeSubmitAttendanceRequest,
  floatEquals,
  type DbClient,
  type SubmitAttendanceRequestData,
} from "./attendance-request";
import { executeSubmitMissedPunch } from "./missed-punch";

export {
  ensureSql,
  executeLogRejectedPunch,
  executeSubmitAttendanceRequest,
  floatEquals,
  type DbClient,
  type SubmitAttendanceRequestData,
};

async function profileOf(userId: string) {
  const sql = await getSql();
  const rows = await sql<Profile>`select user_id, email, username, full_name, phone, title, role, locale,
      device_id, pending_device_id, device_approved, device_bound_at, token_version, active, tenant_id,
      must_change_password
      from profiles where user_id = ${userId}`;
  return rows[0] ?? null;
}

function fail(err: unknown): never {
  if (err instanceof FieldError) throw new Error(err.code);
  throw err;
}

export const bootstrap = createServerFn({ method: "POST" })
  .validator((d: { email?: string; name?: string; deviceId?: string }) => d)
  .middleware([sessionMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const existing = await profileOf(context.userId);

    if (!existing) {
      // A real database requires explicit operator provisioning. A login
      // alone cannot claim an organization, even when its roster is empty.
      if (dbSource !== "pglite") throw new Error("ACCOUNT_REMOVED");
      await withTransaction((tx) => bootstrapLocalAdmin(tx, context.userId, data));
    } else if (!existing.active) {
      // Deactivated by an admin: stays deactivated. Only an admin can re-activate.
      throw new Error("ACCOUNT_DEACTIVATED");
    }
    await requireActor(sql, context.userId, { allowPasswordChange: true });
    if (existing && canSeeAll(existing.role)) {
      // Admin accounts are exempt from employee device-binding gates
      await sql`
        update profiles
        set device_approved = true,
            device_id = coalesce(device_id, ${data.deviceId ?? null}),
            pending_device_id = null
        where user_id = ${context.userId}`;
    }
    return loadHome(context.userId);
  });

async function loadHome(userId: string) {
  const sql = await getSql();
  const me = await profileOf(userId);
  if (!me) throw new Error("NO_PROFILE");
  const today = cairoDate();

  const [allSites, todayAssign, lastCheck, history, unread, pendingRequests, rejectedPunchBoundaries] = await Promise.all([
    sql<Site>`select s.id, s.name, s.address, s.lat, s.lng, s.radius_meters, s.active,
             s.group_id, g.name as group_name, o.max_gps_accuracy_m
      from sites s join organizations o on o.id = s.tenant_id
      left join site_groups g on g.id = s.group_id and g.tenant_id = s.tenant_id
      where s.active = true and s.tenant_id = ${me.tenant_id}
      order by g.name nulls last, s.name`,
    sql<AssignmentRow>`
      select a.id, a.site_id, s.name as site_name, a.task, a.notes,
             coalesce(a.status, 'published') as status,
             a.start_date::text as start_date, a.end_date::text as end_date
      from assignments a join sites s on s.id = a.site_id
      where a.tenant_id = ${me.tenant_id} and a.user_id = ${userId} and a.start_date <= ${today}::date and a.end_date >= ${today}::date
        and coalesce(a.status, 'published') = 'published'
      order by a.start_date limit 20`,
    sql<{ type: string; site_id: number }>`select type, site_id from checkins where tenant_id = ${me.tenant_id} and user_id = ${userId} and is_reversed = false
      order by actual_time desc, id desc limit 1`,
    sql<TimelineEvent>`
      select c.id, c.type, c.distance_meters, c.status, c.flagged, c.flag_reason,
             c.created_at::text as created_at, c.actual_time::text as actual_time, s.name as site_name, c.site_id,
             c.source, c.is_manual, c.reason
      from checkins c join sites s on s.id = c.site_id
      where c.tenant_id = ${me.tenant_id} and c.user_id = ${userId}
        and c.is_reversed = false
        and (c.actual_time at time zone 'Africa/Cairo')::date = ${today}::date
      order by c.actual_time desc limit 30`,
    sql<{ c: number }>`select count(*)::int as c from notifications
      where user_id = ${userId} and read = false`,
    sql<AttendanceRequestRow>`
      select r.id, r.user_id, r.site_id, s.name as site_name, r.type,
             r.attempted_at::text as attempted_at, r.gps_fix_at::text as gps_fix_at,
             r.lat, r.lng, r.accuracy_meters, r.distance_meters, r.advisory_state,
             r.reason, r.device_id, r.status, r.request_kind, r.created_at::text as created_at
      from attendance_requests r
      join sites s on s.id = r.site_id
      where r.tenant_id = ${me.tenant_id} and r.user_id = ${userId}
        and r.status = 'pending'
        and (
          (r.request_kind = 'review_request' and (r.attempted_at at time zone 'Africa/Cairo')::date = ${today}::date)
          or r.request_kind = 'missed_punch'
        )
      order by r.attempted_at desc limit 8`,
    sql<{ type: string; actual_time: string }>`
      select r.type, r.attempted_at::text as actual_time
      from attendance_requests r
      where r.tenant_id = ${me.tenant_id} and r.user_id = ${userId}
        and r.request_kind = 'rejected_punch'
        and r.status = 'rejected'
        and r.type = 'check_out'
        and (r.attempted_at at time zone 'Africa/Cairo')::date = ${today}::date
      order by r.attempted_at asc`,
  ]);

  // Assigned-for-today workers only ever see their assigned site(s) as a
  // check-in option - the same restriction processCheckin enforces
  // server-side, applied here too so the dropdown never offers a site the
  // check-in would just reject anyway. No assignment today = any active
  // site, same as before. The currently open shift's site is always kept
  // in the list regardless: if a reassignment happens mid-shift, the
  // worker still needs to be able to select and close out the site they
  // actually opened - excluding it here would make that site unselectable
  // and deadlock their checkout against the "must be same site" check.
  const openSiteId = lastCheck[0]?.type === "check_in" ? lastCheck[0].site_id : null;
  const assignedSiteIds = new Set(todayAssign.map((a) => a.site_id));
  // While a shift is open the worker may check out from ANY active site, so
  // the assignment filter only applies when they are about to check in.
  const sites =
    assignedSiteIds.size > 0 && openSiteId == null
      ? allSites.filter((s) => assignedSiteIds.has(s.id))
      : allSites;

  let todayHours = 0;
  let openSince: Date | null = null;
  const reqBoundaries = (rejectedPunchBoundaries || []).map((r) => ({
    actual_time: r.actual_time,
    type: r.type,
    is_boundary: true,
  }));
  const allEvents = [
    ...history.map((h) => ({ actual_time: h.actual_time ?? h.created_at, type: h.type, is_boundary: false })),
    ...reqBoundaries,
  ].sort((a, b) => new Date(a.actual_time).getTime() - new Date(b.actual_time).getTime());

  for (const ev of allEvents) {
    const at = new Date(ev.actual_time);
    if (ev.is_boundary) {
      if (ev.type === "check_out" && openSince) {
        todayHours += Math.min(PAYROLL_CAP_HOURS, (at.getTime() - openSince.getTime()) / 3_600_000);
        openSince = null;
      }
      continue;
    }
    if (ev.type === "check_in") openSince = at;
    else if (ev.type === "check_out" && openSince) {
      todayHours += Math.min(PAYROLL_CAP_HOURS, (at.getTime() - openSince.getTime()) / 3_600_000);
      openSince = null;
    }
  }
  if (openSince) {
    todayHours += Math.min(PAYROLL_CAP_HOURS, (Date.now() - openSince.getTime()) / 3_600_000);
  }

  return {
    me,
    sites,
    todayAssign,
    isCheckedIn: lastCheck[0]?.type === "check_in",
    openSiteId: lastCheck[0]?.type === "check_in" ? lastCheck[0].site_id : null,
    timeline: history,
    pendingRequests,
    unread: unread[0]?.c ?? 0,
    today,
    todayHours: Math.round(todayHours * 10) / 10,
  };
}

export type HomeData = Awaited<ReturnType<typeof loadHome>>;

export const refreshHome = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => loadHome(context.userId));

async function recordPunch(userId: string, data: CheckinPayload) {
  try {
    return await processCheckin(userId, data);
  } catch (err) {
    if (err instanceof FieldError && err.code === "OUTSIDE_RADIUS") {
      try {
        const sql = await getSql();
        await executeLogRejectedPunch(sql, userId, data);
      } catch (logErr) {
        if (logErr instanceof Error && logErr.message.startsWith("EVENT_ID_CONFLICT")) {
          throw new FieldError("EVENT_ID_CONFLICT", "Event conflict");
        }
        // ignore non-critical logging failure
      }
    }
    throw err;
  }
}

export const checkInOut = createServerFn({ method: "POST" })
  .validator((d: CheckinPayload) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    try {
      return await recordPunch(context.userId, data);
    } catch (err) {
      fail(err);
    }
  });

// Only a server receipt for this owner and event can settle the local attempt.
// The browser's save time is never used as attendance or payroll time.
export const syncAttendance = createServerFn({ method: "POST" })
  .validator((d: Attempt) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Receipt> => {
    const { clientEventId } = data.payload;
    if (context.userId !== data.userId || context.tenantId !== data.tenantId) {
      return { clientEventId, outcome: "retry", code: "SESSION" };
    }
    try {
      if (data.kind === "review") {
        const sql = await getSql();
        await requireSite(sql, context.tenantId, data.payload.siteId);
        const review = await executeSubmitAttendanceRequest(sql, context.userId, {
          ...data.payload, attemptedAt: undefined,
        });
        return review.status === "rejected"
          ? { clientEventId, outcome: "rejected", code: "REVIEW_REJECTED" }
          : { clientEventId, outcome: "accepted", code: review.status };
      }
      if (data.kind === "missed_punch") {
        const sql = await getSql();
        await requireSite(sql, context.tenantId, data.payload.siteId);
        const missed = await executeSubmitMissedPunch(sql, context.userId, data.payload);
        return missed.status === "rejected"
          ? { clientEventId, outcome: "rejected", code: "REVIEW_REJECTED" }
          : { clientEventId, outcome: "accepted", code: missed.status };
      }
      if (data.kind !== "punch") throw new FieldError("BAD_REQUEST", "Unknown action");
      const result = await recordPunch(context.userId, data.payload);
      return { clientEventId, outcome: "accepted", flag: result.flag_reason };
    } catch (err) {
      const coded = err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
        ? (err as { code: string }).code
        : null;
      const code = err instanceof FieldError ? err.code :
        coded ??
        (err instanceof Error && err.message.startsWith("EVENT_ID_CONFLICT") ? "EVENT_ID_CONFLICT" :
        err instanceof Error && err.message === "SITE_NOT_FOUND" ? "SITE_NOT_FOUND" : null);
      if (!code) throw err;
      if (code === "NO_PROFILE" || code === "ACCOUNT_PENDING") {
        return { clientEventId, outcome: "retry", code: "SESSION" };
      }
      return { clientEventId, outcome: code === "RATE_LIMITED" ? "retry" : "rejected", code };
    }
  });

export const submitAttendanceRequest = createServerFn({ method: "POST" })
  .validator(
    (d: {
      siteId: number;
      type: "check_in" | "check_out";
      lat?: number | null;
      lng?: number | null;
      accuracy?: number | null;
      distanceMeters?: number | null;
      advisoryState: string;
      reason: string;
      deviceId: string;
      deviceSignature?: string;
      devicePublicKey?: string;
      clientEventId: string;
      gpsFixAt?: string | null;
    }) => d,
  )
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireSite(sql, context.tenantId, data.siteId);
    return executeSubmitAttendanceRequest(sql, context.userId, data);
  });

export const loadHistory = createServerFn({ method: "GET" })
  .validator((d: { page?: number; month?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const page = Math.max(0, data.page ?? 0);
    const pageSize = 30;
    const [rows, count, monthly, hours] = await Promise.all([
      sql<TimelineEvent>`
        select c.id, c.type, c.distance_meters, c.status, c.flagged, c.flag_reason,
               c.created_at::text as created_at, c.actual_time::text as actual_time, s.name as site_name, c.site_id,
               c.source, c.is_manual, c.is_reversed, c.reason
        from checkins c join sites s on s.id = c.site_id
        where c.tenant_id = ${context.tenantId} and c.user_id = ${context.userId}
        order by c.actual_time desc
        limit ${pageSize} offset ${page * pageSize}`,
      sql<{ c: number }>`select count(*)::int as c from checkins where tenant_id = ${context.tenantId} and user_id = ${context.userId}`,
      getMonthlyAttendance(sql, context.userId, context.tenantId, data.month),
      getDailyHours(sql, context.userId, context.tenantId, data.month),
    ]);
    return { rows, total: count[0]?.c ?? 0, page, pageSize, monthly, hours };
  });

export const loadAssignments = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const today = cairoDate();
    const rows = await sql<AssignmentRow>`
      select a.id, a.site_id, s.name as site_name, a.task, a.notes,
             coalesce(a.status, 'published') as status,
             a.start_date::text as start_date, a.end_date::text as end_date
      from assignments a join sites s on s.id = a.site_id
      where a.tenant_id = ${context.tenantId} and a.user_id = ${context.userId} and a.end_date >= ${today}::date
        and coalesce(a.status, 'published') = 'published'
      order by a.start_date`;
    const teammates = await sql<{ full_name: string; site_name: string; title: string | null; phone: string | null; task: string | null }>`
      select distinct p.full_name, s.name as site_name, p.title, p.phone, a.task
      from assignments a
      join assignments mine
        on mine.site_id = a.site_id
       and mine.user_id = ${context.userId}
       and a.start_date <= mine.end_date and a.end_date >= mine.start_date
       and coalesce(mine.status, 'published') = 'published'
      join profiles p on p.user_id = a.user_id
      join sites s on s.id = a.site_id
      where a.tenant_id = ${context.tenantId} and mine.tenant_id = a.tenant_id and p.tenant_id = a.tenant_id and a.user_id <> ${context.userId}
        and coalesce(a.status, 'published') = 'published'
        and mine.start_date <= ${today}::date and mine.end_date >= ${today}::date
      order by p.full_name`;
    return { rows, today, teammates };
  });

export const loadReports = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      title: string;
      body: string;
      status: string;
      kind: string;
      category: string | null;
      priority: string;
      photo_data: string | null;
      site_name: string | null;
      created_at: string;
    }>`
      select r.id, r.title, r.body, r.status, r.kind, r.category, r.priority, r.photo_data,
             s.name as site_name, r.created_at::text as created_at
      from reports r left join sites s on s.id = r.site_id
      where r.tenant_id = ${context.tenantId} and r.user_id = ${context.userId}
      order by r.created_at desc limit 50`;
    return { rows };
  });

export const submitReport = createServerFn({ method: "POST" })
  .validator(
    (d: {
      title: string;
      body: string;
      siteId?: number | null;
      kind?: "report" | "site_issue";
      category?: string | null;
      priority?: "low" | "normal" | "high" | "urgent";
      photoData?: string | null;
    }) => d,
  )
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const title = data.title.trim();
    const body = data.body.trim();
    if (!title || !body) throw new Error("Title and details are required.");
    const kind = data.kind === "site_issue" ? "site_issue" : "report";
    const category = (data.category ?? "").trim().slice(0, 40) || null;
    const priority = data.priority ?? "normal";
    if (!["low", "normal", "high", "urgent"].includes(priority)) throw new Error("Invalid priority.");
    let photo: string | null = null;
    if (data.photoData) {
      if (data.photoData.length > 350_000) throw new Error("Photo is too large (max ~250KB).");
      if (!data.photoData.startsWith("data:image/")) throw new Error("Photo must be an image.");
      photo = data.photoData;
    }
    const sql = await getSql();
    const me = await profileOf(context.userId);
    if (!me?.active) throw new Error("ACCOUNT_PENDING");
    if (data.siteId != null) {
      const own = await sql<{ id: number }>`
        select id from sites where id = ${data.siteId} and tenant_id = ${me.tenant_id}`;
      if (!own[0]) throw new Error("Site not found.");
    }
    await sql`insert into reports (user_id, site_id, title, body, kind, category, priority, photo_data)
      values (${context.userId}, ${data.siteId ?? null}, ${title}, ${body}, ${kind}, ${category}, ${priority}, ${photo})`;
    await sql`insert into activity_logs (user_id, kind, detail)
      values (${context.userId}, ${kind}, ${title})`;
    const admins = await sql<{ user_id: string }>`
      select user_id from profiles
      where role = 'admin' and active = true and tenant_id = ${me.tenant_id}`;
    const who = me.full_name;
    const heading = kind === "site_issue" ? "Site issue" : "New field report";
    await notifyAndPush(
      sql, context.tenantId,
      admins.map((a) => a.user_id),
      heading,
      `${who}: ${title}`,
      kind,
    );
    return { ok: true };
  });

export const loadNotifications = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      title: string;
      body: string;
      kind: string;
      read: boolean;
      created_at: string;
    }>`
      select id, title, body, kind, read, created_at::text as created_at
      from notifications where user_id = ${context.userId}
      order by created_at desc limit 40`;
    return { rows };
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await sql`update notifications set read = true where user_id = ${context.userId}`;
    return { ok: true };
  });

export const updateProfile = createServerFn({ method: "POST" })
  .validator((d: { fullName?: string; phone?: string; locale?: "en" | "ar" }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const locale = data.locale === "ar" || data.locale === "en" ? data.locale : null;
    const name = data.fullName?.trim() || null;
    const phone = data.phone !== undefined ? data.phone : null;
    await sql`update profiles set
      full_name = coalesce(${name}, full_name),
      phone = coalesce(${phone}, phone),
      locale = coalesce(${locale}, locale)
      where user_id = ${context.userId}`;
    return loadHome(context.userId);
  });

export const updateLocale = createServerFn({ method: "POST" })
  .validator((d: { locale: "en" | "ar" }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`update profiles set locale = ${data.locale} where user_id = ${context.userId}`;
    return { ok: true };
  });

export const saveBiometric = createServerFn({ method: "POST" })
  .validator((d: { credentialId: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const id = data.credentialId.trim().slice(0, 255);
    if (!id) throw new Error("BIO_MISSING");
    const sql = await getSql();
    await sql`
      update profiles
      set pending_device_webauthn_id = ${id},
          device_webauthn_id = coalesce(device_webauthn_id, ${id})
      where user_id = ${context.userId}`;
    return { ok: true };
  });

/**
 * PIN fallback for devices with no fingerprint/Face ID sensor (or none
 * enrolled at the OS level), so BiometricGate isn't a dead end for them.
 * Stored as `${saltHex}:${hashHex}` — never the raw PIN.
 */
const scryptAsync = promisify(scrypt);
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;

async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scryptAsync(pin, salt, 32)) as Buffer;
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

async function verifyPinHash(pin: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const derived = (await scryptAsync(pin, salt, expected.length)) as Buffer;
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export const getPinStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql`select pin_hash from profiles where user_id = ${context.userId}`;
    const row = rows[0] as { pin_hash: string | null } | undefined;
    return { hasPin: Boolean(row?.pin_hash) };
  });

export const setDevicePin = createServerFn({ method: "POST" })
  .validator((d: { pin: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const pin = data.pin.trim();
    if (!/^\d{4,8}$/.test(pin)) throw new Error("PIN_INVALID");
    const hash = await hashPin(pin);
    const sql = await getSql();
    await sql`
      update profiles
      set pin_hash = ${hash}, pin_fail_count = 0, pin_locked_until = null
      where user_id = ${context.userId}`;
    return { ok: true };
  });

export const verifyDevicePin = createServerFn({ method: "POST" })
  .validator((d: { pin: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql`
      select pin_hash, pin_fail_count, pin_locked_until
      from profiles where user_id = ${context.userId}`;
    const row = rows[0] as
      | { pin_hash: string | null; pin_fail_count: number; pin_locked_until: string | null }
      | undefined;
    if (!row?.pin_hash) throw new Error("PIN_MISSING");
    if (row.pin_locked_until && new Date(row.pin_locked_until) > new Date()) {
      throw new Error("PIN_LOCKED");
    }
    const ok = await verifyPinHash(data.pin.trim(), row.pin_hash);
    if (!ok) {
      const fails = row.pin_fail_count + 1;
      const lockedUntil =
        fails >= PIN_MAX_ATTEMPTS
          ? new Date(Date.now() + PIN_LOCK_MINUTES * 60_000).toISOString()
          : null;
      await sql`
        update profiles
        set pin_fail_count = ${fails}, pin_locked_until = ${lockedUntil}
        where user_id = ${context.userId}`;
      throw new Error(lockedUntil ? "PIN_LOCKED" : "PIN_WRONG");
    }
    await sql`update profiles set pin_fail_count = 0, pin_locked_until = null
      where user_id = ${context.userId}`;
    return { ok: true };
  });

export const loadTeamPunches = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const me = await profileOf(context.userId);
    if (!me) throw new Error("NO_PROFILE");
    if (!me.active && !canSeeAll(me.role)) throw new Error("ACCOUNT_PENDING");
    const sql = await getSql();
    const today = cairoDate();
    const rows = await loadTodayPunches(sql, today, context.tenantId);
    return { rows, today };
  });
