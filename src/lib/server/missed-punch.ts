import { addCairoDays, cairoDate, cairoToIso, STALE_SHIFT_HOURS } from "../geo.ts";
import { ensureSql, FieldError, profileOf, type DbClient } from "./attendance-request.ts";
import { adminTenant, denySelfApproval } from "./access.ts";
import type { Sql } from "../db.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const FUTURE_DRIFT_MS = 2 * 60 * 1000;
export const MISSED_PUNCH_WINDOW_DAYS = 7;

export function missedPunchWindowStart(today = cairoDate()): string {
  return addCairoDays(today, -(MISSED_PUNCH_WINDOW_DAYS - 1));
}

export function missedPunchNeedsHrEscalation(requestedAtIso: string, today = cairoDate()): boolean {
  return cairoDate(new Date(requestedAtIso)) < missedPunchWindowStart(today);
}

/** No payroll-period lock is defined in the current schema. */
export async function payrollPeriodLocked(
  _sql: Sql,
  _tenantId: number,
  _requestedAtIso: string,
): Promise<boolean> {
  return false;
}

export type SubmitMissedPunchData = {
  siteId: number;
  type: "check_in" | "check_out";
  cairoDate: string;
  cairoTime: string;
  reason: string;
  deviceId?: string;
  clientEventId: string;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
};

export type MissedPunchFacts = {
  userId: string;
  tenantId: number;
  siteId: number;
  type: "check_in" | "check_out";
  requestedAtIso: string;
};

function requestedInstant(data: { cairoDate: string; cairoTime: string }): Date {
  if (!DATE.test(data.cairoDate) || !TIME.test(data.cairoTime)) {
    throw new FieldError("BAD_REQUEST", "BAD_REQUEST: Cairo date and time are required.");
  }
  const iso = cairoToIso(data.cairoDate, data.cairoTime);
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) {
    throw new FieldError("BAD_REQUEST", "BAD_REQUEST: Invalid Cairo date or time.");
  }
  return at;
}

export async function assertMissedPunchConsistency(
  sql: Sql,
  facts: MissedPunchFacts,
  nowMs = Date.now(),
) {
  const atMs = new Date(facts.requestedAtIso).getTime();
  if (!Number.isFinite(atMs)) {
    throw new FieldError("BAD_REQUEST", "BAD_REQUEST: Invalid requested attendance time.");
  }
  if (atMs > nowMs + FUTURE_DRIFT_MS) {
    throw new FieldError("FUTURE_TIME", "FUTURE_TIME: Requested attendance time cannot be in the future.");
  }

  const siteRows = await sql<{ id: number; active: boolean }>`
    select id, active from sites
    where tenant_id = ${facts.tenantId} and id = ${facts.siteId}`;
  const site = siteRows[0];
  if (!site) throw new FieldError("SITE_NOT_FOUND", "SITE_NOT_FOUND: Site not found.");
  if (!site.active) throw new FieldError("SITE_INACTIVE", "SITE_INACTIVE: Cannot request attendance for an inactive site.");

  const day = cairoDate(new Date(facts.requestedAtIso));
  const leave = await sql<{ id: number }>`
    select id from leave_requests
    where tenant_id = ${facts.tenantId} and user_id = ${facts.userId}
      and status = 'approved'
      and start_date <= ${day}::date
      and end_date >= ${day}::date
    limit 1`;
  if (leave[0]) {
    throw new FieldError("ON_LEAVE", "ON_LEAVE: Approved leave covers the requested date.");
  }

  if (facts.type === "check_in") {
    const assignments = await sql<{ site_id: number }>`
      select site_id from assignments
      where tenant_id = ${facts.tenantId} and user_id = ${facts.userId}
        and start_date <= ${day}::date
        and end_date >= ${day}::date
        and coalesce(status, 'published') = 'published'`;
    if (assignments.length > 0 && !assignments.some((row) => row.site_id === facts.siteId)) {
      throw new FieldError(
        "SITE_NOT_ASSIGNED",
        "SITE_NOT_ASSIGNED: The requested site is not an authorized assignment for that Cairo date.",
      );
    }
  }

  const dupPunch = await sql<{ id: number }>`
    select id from checkins
    where tenant_id = ${facts.tenantId} and user_id = ${facts.userId}
      and is_reversed = false
      and type = ${facts.type}
      and abs(extract(epoch from (actual_time - ${facts.requestedAtIso}::timestamptz))) < 60
    limit 1`;
  if (dupPunch[0]) {
    throw new FieldError("DUPLICATE_PUNCH", "DUPLICATE_PUNCH: An attendance punch already exists within 1 minute of this time.");
  }

  const prevRows = await sql<{ type: string; actual_time: string }>`
    select type, actual_time::text as actual_time from checkins
    where tenant_id = ${facts.tenantId} and user_id = ${facts.userId}
      and is_reversed = false
      and actual_time <= ${facts.requestedAtIso}::timestamptz
    order by actual_time desc, id desc
    limit 1`;
  const nextRows = await sql<{ type: string; actual_time: string }>`
    select type, actual_time::text as actual_time from checkins
    where tenant_id = ${facts.tenantId} and user_id = ${facts.userId}
      and is_reversed = false
      and actual_time >= ${facts.requestedAtIso}::timestamptz
    order by actual_time asc, id asc
    limit 1`;
  const prev = prevRows[0];
  const next = nextRows[0];

  if (facts.type === "check_in") {
    if (prev && prev.type === "check_in") {
      const hoursSincePrev = (atMs - new Date(prev.actual_time).getTime()) / 3_600_000;
      if (hoursSincePrev < STALE_SHIFT_HOURS) {
        throw new FieldError("ALREADY_CHECKED_IN", "ALREADY_CHECKED_IN: An unclosed check-in already exists before this time.");
      }
    }
    if (next && next.type === "check_in") {
      const hoursUntilNext = (new Date(next.actual_time).getTime() - atMs) / 3_600_000;
      if (hoursUntilNext < STALE_SHIFT_HOURS) {
        throw new FieldError("INVALID_SEQUENCE", "INVALID_SEQUENCE: Cannot place a check-in immediately before another check-in.");
      }
    }
  } else {
    if (!prev || prev.type !== "check_in" || atMs <= new Date(prev.actual_time).getTime()) {
      throw new FieldError("NOT_CHECKED_IN", "NOT_CHECKED_IN: A check-out needs a preceding open check-in.");
    }
    const hoursSincePrev = (atMs - new Date(prev.actual_time).getTime()) / 3_600_000;
    if (hoursSincePrev >= STALE_SHIFT_HOURS) {
      throw new FieldError("STALE_SHIFT", `STALE_SHIFT: Preceding check-in is more than ${STALE_SHIFT_HOURS} hours old.`);
    }
    if (next && next.type === "check_out") {
      const hoursUntilNext = (new Date(next.actual_time).getTime() - atMs) / 3_600_000;
      if (hoursUntilNext < STALE_SHIFT_HOURS) {
        throw new FieldError("INVALID_SEQUENCE", "INVALID_SEQUENCE: Cannot place a check-out immediately before another check-out.");
      }
    }
  }
}

export async function executeSubmitMissedPunch(
  sqlOrDb: DbClient,
  userId: string,
  data: SubmitMissedPunchData,
) {
  const sql = ensureSql(sqlOrDb);
  const reason = (data.reason ?? "").trim();
  if (reason.length < 5) {
    throw new FieldError("BAD_REQUEST", "BAD_REQUEST: A specific explanation (at least 5 characters) is required.");
  }
  if (data.type !== "check_in" && data.type !== "check_out") {
    throw new FieldError("BAD_REQUEST", "BAD_REQUEST: Choose check-in or check-out.");
  }

  const me = await profileOf(userId, sql);
  if (!me || !me.active) throw new FieldError("ACCOUNT_PENDING", "ACCOUNT_PENDING: Account is not active.");

  const profile = await sql<{ tenant_id: number; role: string }>`
    select tenant_id, role from profiles where user_id = ${userId}`;
  const actor = profile[0];
  if (!actor) throw new FieldError("NO_PROFILE", "NO_PROFILE: No profile");
  if (actor.role === "ceo") throw new FieldError("FORBIDDEN", "FORBIDDEN: CEO cannot request attendance punches.");

  const requestedAt = requestedInstant(data);
  const requestedAtIso = requestedAt.toISOString();
  const deviceId = data.deviceId ?? "unknown";
  const lat = data.lat ?? null;
  const lng = data.lng ?? null;
  const accuracy = data.accuracy ?? null;

  const existing = await sql<{
    id: number;
    user_id: string;
    site_id: number;
    type: string;
    request_kind: string;
    reason: string;
    attempted_at: string;
    status: string;
  }>`
    select id, user_id, site_id, type, request_kind, reason,
           attempted_at::text as attempted_at, status
    from attendance_requests
    where user_id = ${userId} and client_event_id = ${data.clientEventId}
    limit 1`;
  if (existing[0]) {
    const ex = existing[0];
    const same =
      ex.user_id === userId &&
      Number(ex.site_id) === Number(data.siteId) &&
      ex.type === data.type &&
      ex.request_kind === "missed_punch" &&
      ex.reason.trim() === reason &&
      new Date(ex.attempted_at).toISOString() === requestedAtIso;
    if (!same) {
      throw new FieldError("EVENT_ID_CONFLICT", "EVENT_ID_CONFLICT: Client event ID has already been used for a different request.");
    }
    return { id: ex.id, status: ex.status, replayed: true };
  }

  await sql`select user_id from profiles where tenant_id = ${actor.tenant_id} and user_id = ${userId} for update`;

  await assertMissedPunchConsistency(sql, {
    userId,
    tenantId: actor.tenant_id,
    siteId: data.siteId,
    type: data.type,
    requestedAtIso,
  });

  const duplicatePending = await sql<{ id: number }>`
    select id from attendance_requests
    where tenant_id = ${actor.tenant_id} and user_id = ${userId}
      and request_kind = 'missed_punch'
      and status = 'pending'
      and type = ${data.type}
      and site_id = ${data.siteId}
      and abs(extract(epoch from (attempted_at - ${requestedAtIso}::timestamptz))) < 60
    limit 1`;
  if (duplicatePending[0]) {
    throw new FieldError("DUPLICATE_REQUEST", "DUPLICATE_REQUEST: A pending missed-punch request already exists for this time.");
  }

  const inserted = await sql<{ id: number; status: string }>`
    insert into attendance_requests (
      user_id, site_id, type, attempted_at, gps_fix_at, lat, lng,
      accuracy_meters, distance_meters, advisory_state, reason, device_id,
      client_event_id, status, request_kind, created_at
    ) values (
      ${userId}, ${data.siteId}, ${data.type}, ${requestedAtIso},
      null, ${lat}, ${lng}, ${accuracy}, null, 'missed_punch', ${reason},
      ${deviceId}, ${data.clientEventId}, 'pending', 'missed_punch', now()
    )
    on conflict (tenant_id, client_event_id) do nothing
    returning id, status`;

  const row = inserted[0];
  if (!row) {
    const raced = await sql<{ id: number; status: string; request_kind: string }>`
      select id, status, request_kind from attendance_requests
      where user_id = ${userId} and client_event_id = ${data.clientEventId}
      limit 1`;
    const ex = raced[0];
    if (!ex || ex.request_kind !== "missed_punch") {
      throw new FieldError("EVENT_ID_CONFLICT", "EVENT_ID_CONFLICT: Client event ID has already been used for a different request.");
    }
    return { id: ex.id, status: ex.status, replayed: true };
  }

  await sql`
    insert into activity_logs (user_id, kind, detail)
    values (
      ${userId},
      'missed_punch_request',
      ${`Submitted missed ${data.type} for site #${data.siteId} at ${requestedAtIso}: ${reason}`}
    )`;

  return {
    id: row.id,
    status: row.status,
    replayed: false,
    requestedAt: requestedAtIso,
    hrEscalationRequired: missedPunchNeedsHrEscalation(requestedAtIso),
  };
}

export async function executeDecideMissedPunch(
  sqlOrDb: DbClient,
  adminUserId: string,
  data: { requestId: number; decision: "approve" | "reject"; adminNotes?: string },
) {
  const sql = ensureSql(sqlOrDb);
  const notes = (data.adminNotes ?? "").trim();
  const tenantId = await adminTenant(sql, adminUserId);
  const rows = await sql<{
    id: number;
    user_id: string;
    site_id: number;
    type: "check_in" | "check_out";
    request_kind: string;
    attempted_at: string;
    reason: string;
    device_id: string;
    status: string;
    site_lat: number;
    site_lng: number;
    site_name: string;
    full_name: string;
    user_active: boolean;
  }>`
    select r.id, r.user_id, r.site_id, r.type, r.request_kind, r.attempted_at::text as attempted_at,
           r.reason, r.device_id, r.status, s.lat as site_lat, s.lng as site_lng, s.name as site_name,
           p.full_name, p.active as user_active
    from attendance_requests r
    join sites s on s.id = r.site_id and s.tenant_id = r.tenant_id
    join profiles p on p.user_id = r.user_id and p.tenant_id = r.tenant_id
    where r.tenant_id = ${tenantId} and r.id = ${data.requestId}
    for update`;
  const req = rows[0];
  if (!req) throw new Error("REQUEST_NOT_FOUND");
  denySelfApproval(adminUserId, req.user_id);
  if (req.request_kind !== "missed_punch") {
    throw new Error("INVALID_REQUEST_KIND: Only missed-punch requests use this decision path.");
  }
  if (req.status !== "pending") {
    throw new Error("ALREADY_REVIEWED: This request has already been processed.");
  }

  if (data.decision === "reject") {
    await sql`
      update attendance_requests
      set status = 'rejected', reviewed_by = ${adminUserId}, reviewed_at = now(), admin_notes = ${notes || null}
      where tenant_id = ${tenantId} and id = ${data.requestId} and status = 'pending'`;
    await sql`
      insert into activity_logs (user_id, kind, detail)
      values (${adminUserId}, 'attendance_request_rejected', ${`Rejected missed punch #${req.id} for ${req.full_name}: ${notes}`})`;
    return { success: true, status: "rejected" as const };
  }

  if (!req.user_active) throw new Error("EMPLOYEE_INACTIVE: Cannot approve attendance for inactive employee.");
  await sql`select user_id from profiles where tenant_id = ${tenantId} and user_id = ${req.user_id} for update`;

  const requestedAtIso = new Date(req.attempted_at).toISOString();
  if (missedPunchNeedsHrEscalation(requestedAtIso)) {
    throw new Error("HR_ESCALATION_REQUIRED: Requests older than 7 Cairo calendar days need authorized HR escalation and stay pending.");
  }
  if (await payrollPeriodLocked(sql, tenantId, requestedAtIso)) {
    throw new Error("PAYROLL_LOCKED: This payroll period is locked. Original attendance is preserved and the request stays pending until a controlled adjustment is available.");
  }

  try {
    await assertMissedPunchConsistency(sql, {
      userId: req.user_id,
      tenantId,
      siteId: req.site_id,
      type: req.type,
      requestedAtIso,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "STALE_DECISION";
    throw new Error(`STALE_DECISION: ${message}`);
  }

  const approvalEventId = `appr-req-${req.id}`;
  const existingPunch = await sql<{ id: number }>`
    select id from checkins where tenant_id = ${tenantId} and client_event_id = ${approvalEventId} limit 1`;
  if (existingPunch[0]) {
    throw new Error("ALREADY_APPROVED: A checkin record for this request already exists.");
  }

  const updated = await sql<{ id: number }>`
    update attendance_requests
    set status = 'approved', reviewed_by = ${adminUserId}, reviewed_at = now(), admin_notes = ${notes || null}
    where tenant_id = ${tenantId} and id = ${data.requestId} and status = 'pending'
    returning id`;
  if (!updated[0]) throw new Error("ALREADY_REVIEWED: This request has already been processed.");

  const approvalReason = `Approved missed punch #${req.id}: ${req.reason}${notes ? ` [Admin Note: ${notes}]` : ""}`;
  const inserted = await sql<{ id: number; actual_time: string }>`
    insert into checkins (
      user_id, site_id, type, client_event_id, lat, lng, accuracy_meters, distance_meters, status,
      device_id, device_matched, flagged, source, is_manual, actual_time, gps_fix_at,
      created_by, reason, created_at
    ) values (
      ${req.user_id}, ${req.site_id}, ${req.type}, ${approvalEventId},
      null, null, null, 0, 'inside',
      ${req.device_id}, true, false, 'manual', true, ${req.attempted_at}, null,
      ${adminUserId}, ${approvalReason}, now()
    )
    returning id, actual_time::text as actual_time`;
  const checkin = inserted[0]!;

  await sql`
    insert into manual_attendance_audit (
      checkin_id, admin_id, action, reason, target_user_id, actual_time, details
    ) values (
      ${checkin.id}, ${adminUserId}, 'create', ${approvalReason}, ${req.user_id},
      ${req.attempted_at},
      ${JSON.stringify({ requestId: req.id, type: req.type, siteId: req.site_id, adminId: adminUserId, kind: "missed_punch" })}
    )`;
  await sql`
    insert into activity_logs (user_id, kind, detail)
    values (${adminUserId}, 'manual_attendance_approved', ${`Approved missed punch #${req.id} (${req.type}) for ${req.full_name}`})`;

  return { success: true, status: "approved" as const, checkinId: checkin.id, actual_time: checkin.actual_time };
}
