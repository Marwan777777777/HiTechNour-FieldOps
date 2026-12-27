import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setupTenants } from "./tenant-test-db.mjs";
import { cairoDate, cairoToIso } from "../src/lib/geo.ts";
import { executeSubmitMissedPunch, executeDecideMissedPunch, missedPunchWindowStart } from "../src/lib/server/missed-punch.ts";
import { loadLiveMap } from "../src/lib/server/live-map.ts";
import { requireActor } from "../src/lib/server/tenant.ts";
import { addCairoDays } from "../src/lib/geo.ts";
import { attendanceQueue } from "../src/lib/offline-queue.ts";
import { dict, t } from "../src/lib/i18n.ts";
import { readFileSync } from "node:fs";

function cairoYesterday(hour, minute) {
  const today = cairoDate();
  const [y, m, d] = today.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d) - 24 * 60 * 60 * 1000;
  const day = new Date(utc).toISOString().slice(0, 10);
  return { day, iso: cairoToIso(day, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`) };
}

describe("missed punch requests", () => {
  it("keeps a missing-GPS request pending and records requested time separately", async () => {
    const { pg, sql } = await setupTenants();
    try {
      const when = cairoYesterday(8, 15);
      const submitted = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_in",
        cairoDate: when.day,
        cairoTime: "08:15",
        reason: "Forgot to punch after leaving the gate",
        deviceId: "phone-1",
        clientEventId: "miss-1",
        lat: null,
        lng: null,
        accuracy: null,
      });
      assert.equal(submitted.status, "pending");
      const row = (await sql`select request_kind, status, lat, lng, attempted_at::text as attempted_at, created_at::text as created_at
        from attendance_requests where id = ${submitted.id}`)[0];
      assert.equal(row.request_kind, "missed_punch");
      assert.equal(row.status, "pending");
      assert.equal(row.lat, null);
      assert.equal(row.lng, null);
      assert.equal(new Date(row.attempted_at).toISOString(), when.iso);
      assert.notEqual(new Date(row.created_at).toISOString(), new Date(row.attempted_at).toISOString());
      const punches = await sql`select id from checkins where user_id = 'htn_eng'`;
      assert.equal(punches.length, 0);
    } finally {
      await pg.close();
    }
  });

  it("accepts an empty missed-punch reason", async () => {
    const { pg, sql } = await setupTenants();
    try {
      const when = cairoYesterday(8, 20);
      const submitted = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_in",
        cairoDate: when.day,
        cairoTime: "08:20",
        reason: "   ",
        deviceId: "phone-1",
        clientEventId: "miss-empty-reason",
        lat: null,
        lng: null,
        accuracy: null,
      });
      assert.equal(submitted.status, "pending");
      const row = (await sql`select reason, status, request_kind from attendance_requests where id = ${submitted.id}`)[0];
      assert.equal(row.reason, "");
      assert.equal(row.status, "pending");
      assert.equal(row.request_kind, "missed_punch");
      const sheet = readFileSync(new URL("../src/components/worker/missed-punch-sheet.tsx", import.meta.url), "utf8");
      assert.doesNotMatch(sheet, /reason\.trim\(\)\.length < 5/);
      assert.doesNotMatch(sheet, /disabled=\{[^}]*reason/);
      assert.match(sheet, /optional/);
      const server = readFileSync(new URL("../src/lib/server/missed-punch.ts", import.meta.url), "utf8");
      assert.doesNotMatch(server, /reason\.length < 5/);
      const copy = readFileSync(new URL("../src/lib/i18n.ts", import.meta.url), "utf8");
      assert.doesNotMatch(copy, /missedPunchReasonPlaceholder: "Explain why the punch was missed \(at least 5 characters\)/);
      assert.doesNotMatch(copy, /missedPunchReasonPlaceholder: "وضح سبب تفويت التسجيل \(٥ أحرف على الأقل\)/);
      const worker = readFileSync(new URL("../src/components/worker-app.tsx", import.meta.url), "utf8");
      assert.match(worker, /MissedPunchSheet/);
      assert.doesNotMatch(worker, /reviewReason\.trim\(\)\.length < 5/);
      assert.doesNotMatch(worker, /reason\.length < 5/);
      const reviewServer = readFileSync(new URL("../src/lib/server/attendance-request.ts", import.meta.url), "utf8");
      assert.doesNotMatch(reviewServer, /reason\.length < 5/);
      const admin = readFileSync(new URL("../src/components/admin-app.tsx", import.meta.url), "utf8");
      assert.doesNotMatch(admin, /manualReason\.trim\(\)\.length < 5/);
      assert.doesNotMatch(admin, /reversalReason\.trim\(\)\.length < 5/);
      const adminServer = readFileSync(new URL("../src/lib/server/admin.ts", import.meta.url), "utf8");
      assert.doesNotMatch(adminServer, /reason\.length < 5/);
      assert.doesNotMatch(copy, /manualPunchReasonPlaceholder: "Mandatory operational reason for manual entry \(min 5 chars\)/);
      assert.doesNotMatch(copy, /manualPunchReasonPlaceholder: "سبب إدخال الحضور اليدوي إلزامي \(٥ أحرف على الأقل\)/);
      assert.doesNotMatch(copy, /reversalReasonPlaceholder: "Mandatory reason for reversal/);
      assert.doesNotMatch(copy, /reversalReasonPlaceholder: "سبب إلغاء التسجيل إلزامي/);
    } finally {
      await pg.close();
    }
  });

  it("approves once, rejects independently, and allows admin self-review while blocking foreign tenant, future time and stale approval", async () => {
    const { pg, sql } = await setupTenants();
    try {
      await sql`insert into profiles (user_id, full_name, role, active) values ('htn_admin2', 'HTN Admin Two', 'admin', true)`;
      const when = cairoYesterday(9, 0);
      const first = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_in",
        cairoDate: when.day,
        cairoTime: "09:00",
        reason: "Missed morning check-in",
        clientEventId: "miss-approve",
      });
      await assert.rejects(
        executeDecideMissedPunch(sql, "htn_eng", { requestId: first.id, decision: "approve" }),
        /FORBIDDEN|SELF_APPROVAL/,
      );
      await assert.rejects(
        executeDecideMissedPunch(sql, "acme_admin", { requestId: first.id, decision: "approve" }),
        /REQUEST_NOT_FOUND|FORBIDDEN/,
      );
      const approved = await executeDecideMissedPunch(sql, "htn_admin", { requestId: first.id, decision: "approve" });
      assert.equal(approved.status, "approved");
      const punch = (await sql`select type, actual_time::text as actual_time, is_manual, source, lat, lng from checkins where id = ${approved.checkinId}`)[0];
      assert.equal(punch.type, "check_in");
      assert.equal(punch.is_manual, true);
      assert.equal(punch.lat, null);
      assert.equal(punch.lng, null);
      assert.equal(new Date(punch.actual_time).toISOString(), when.iso);
      await assert.rejects(
        executeDecideMissedPunch(sql, "htn_admin2", { requestId: first.id, decision: "approve" }),
        /ALREADY_REVIEWED/,
      );

      const second = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_out",
        cairoDate: when.day,
        cairoTime: "17:00",
        reason: "Missed evening check-out",
        clientEventId: "miss-reject",
      });
      const rejected = await executeDecideMissedPunch(sql, "htn_admin", { requestId: second.id, decision: "reject", adminNotes: "No evidence" });
      assert.equal(rejected.status, "rejected");
      const afterReject = await sql`select id from checkins where user_id = 'htn_eng' and type = 'check_out'`;
      assert.equal(afterReject.length, 0);

      const tomorrow = cairoDate(new Date(Date.now() + 36 * 60 * 60 * 1000));
      await assert.rejects(
        executeSubmitMissedPunch(sql, "htn_eng", {
          siteId: 1,
          type: "check_in",
          cairoDate: tomorrow,
          cairoTime: "08:00",
          reason: "Future punch request",
          clientEventId: "miss-future",
        }),
        /FUTURE_TIME/,
      );

      await sql`insert into attendance_requests (
        user_id, site_id, type, attempted_at, advisory_state, reason, device_id, client_event_id, status, request_kind
      ) values (
        'htn_admin', 1, 'check_in', ${when.iso}, 'missed_punch', 'Admin forgot punch', 'admin-phone', 'miss-self', 'pending', 'missed_punch'
      )`;
      const selfReq = (await sql`select id from attendance_requests where client_event_id = 'miss-self'`)[0];
      const selfApproved = await executeDecideMissedPunch(sql, "htn_admin", { requestId: selfReq.id, decision: "approve" });
      assert.equal(selfApproved.status, "approved");
      const selfPunch = (await sql`select user_id, is_manual from checkins where id = ${selfApproved.checkinId}`)[0];
      assert.equal(selfPunch.user_id, "htn_admin");
      assert.equal(selfPunch.is_manual, true);

      const stale = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_out",
        cairoDate: when.day,
        cairoTime: "17:05",
        reason: "Need checkout after missed in",
        clientEventId: "miss-stale",
      });
      await sql`insert into checkins (user_id, site_id, type, client_event_id, lat, lng, distance_meters, status, device_id, actual_time)
        values ('htn_eng', 1, 'check_out', 'live-out', 30.05, 31.33, 10, 'inside', 'phone-1', ${cairoToIso(when.day, "17:10")})`;
      await assert.rejects(
        executeDecideMissedPunch(sql, "htn_admin", { requestId: stale.id, decision: "approve" }),
        /STALE_DECISION/,
      );
      const stillPending = (await sql`select status from attendance_requests where id = ${stale.id}`)[0];
      assert.equal(stillPending.status, "pending");
    } finally {
      await pg.close();
    }
  });

  it("enforces tenant site, assignment, overnight checkout and duplicate replay", async () => {
    const { pg, sql } = await setupTenants();
    try {
      // Use a completed overnight shift regardless of the runner's current Cairo time.
      const checkoutDay = addCairoDays(cairoDate(), -1);
      const when = { day: addCairoDays(checkoutDay, -1) };
      await assert.rejects(
        executeSubmitMissedPunch(sql, "htn_eng", {
          siteId: 501,
          type: "check_in",
          cairoDate: when.day,
          cairoTime: "08:00",
          reason: "Wrong company site",
          clientEventId: "miss-foreign-site",
        }),
        /SITE_NOT_FOUND/,
      );

      await sql`insert into sites (id, name, lat, lng, radius_meters, tenant_id) values (20, 'Second HTN', 30.1, 31.2, 150, 1)`;
      await sql`insert into assignments (user_id, site_id, start_date, end_date, status, tenant_id)
        values ('htn_eng', 20, ${when.day}::date, ${when.day}::date, 'published', 1)`;
      await assert.rejects(
        executeSubmitMissedPunch(sql, "htn_eng", {
          siteId: 1,
          type: "check_in",
          cairoDate: when.day,
          cairoTime: "08:00",
          reason: "Not the assigned site",
          clientEventId: "miss-unassigned",
        }),
        /SITE_NOT_ASSIGNED/,
      );

      const overnightIn = await executeSubmitMissedPunch(sql, "acme_eng", {
        siteId: 501,
        type: "check_in",
        cairoDate: when.day,
        cairoTime: "22:00",
        reason: "Forgot overnight check-in",
        clientEventId: "miss-night-in",
      });
      await executeDecideMissedPunch(sql, "acme_admin", { requestId: overnightIn.id, decision: "approve" });
      const checkoutTime = "06:00";
      const overnightOut = await executeSubmitMissedPunch(sql, "acme_eng", {
        siteId: 501,
        type: "check_out",
        cairoDate: checkoutDay,
        cairoTime: checkoutTime,
        reason: "Forgot overnight check-out",
        clientEventId: "miss-night-out",
      });
      assert.equal(overnightOut.status, "pending");

      const replay = await executeSubmitMissedPunch(sql, "acme_eng", {
        siteId: 501,
        type: "check_in",
        cairoDate: when.day,
        cairoTime: "22:00",
        reason: "Forgot overnight check-in",
        clientEventId: "miss-night-in",
      });
      assert.equal(replay.replayed, true);
    } finally {
      await pg.close();
    }
  });

  it("does not claim a missed punch was submitted until the offline queue saved it", async () => {
    const rows = new Map();
    const store = async ({ tenantId, userId }, edit) => {
      const key = JSON.stringify([tenantId, userId]);
      const [next, result] = edit(structuredClone(rows.get(key)));
      rows.set(key, structuredClone(next));
      return result;
    };
    const queue = attendanceQueue(store, () => 1);
    const owner = { tenantId: 1, userId: "htn_eng" };
    await queue.save({
      ...owner,
      kind: "punch",
      payload: { clientEventId: "queued-punch", type: "check_in", siteId: 1 },
    });
    await assert.rejects(
      queue.save({
        ...owner,
        kind: "missed_punch",
        payload: {
          siteId: 1,
          type: "check_out",
          cairoDate: "2026-12-26",
          cairoTime: "17:00",
          reason: "Forgot checkout",
          clientEventId: "queued-miss",
        },
      }),
      /PENDING_ATTEMPT/,
    );
    assert.equal((await queue.read(owner)).attempt.kind, "punch");
  });

  it("keeps English and Arabic missed-punch copy and phone-sized controls", () => {
    assert.equal(t("en", "forgotPunch"), "Forgot to check in or out?");
    assert.equal(t("ar", "forgotPunch"), "نسيت تسجيل الحضور أو الانصراف؟");
    assert.equal(dict.en.forgotPunch.length > 0, true);
    assert.equal(dict.ar.forgotPunch.length > 0, true);
    const sheet = readFileSync(new URL("../src/components/worker/missed-punch-sheet.tsx", import.meta.url), "utf8");
    const card = readFileSync(new URL("../src/components/worker/attendance-card.tsx", import.meta.url), "utf8");
    const history = readFileSync(new URL("../src/components/worker-app.tsx", import.meta.url), "utf8");
    assert.match(sheet, /min-h-11/);
    assert.match(sheet, /dir="ltr"/);
    assert.match(card, /forgotPunch/);
    assert.match(card, /min-h-11/);
    assert.match(history, /forgotPunch/);
    assert.match(history, /requestedTime/);
    assert.match(history, /recordedTime/);
    assert.equal(t("en", "manualUnverified"), "Manually verified");
    assert.equal(t("ar", "manualUnverified"), "موثّق يدوياً");
  });

  it("keeps requests older than 7 Cairo days pending for HR escalation", async () => {
    const { pg, sql } = await setupTenants();
    try {
      const oldDay = addCairoDays(cairoDate(), -8);
      const submitted = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_in",
        cairoDate: oldDay,
        cairoTime: "08:00",
        reason: "Forgot punch more than a week ago",
        clientEventId: "miss-old",
      });
      assert.equal(submitted.status, "pending");
      assert.equal(submitted.hrEscalationRequired, true);
      await assert.rejects(
        executeDecideMissedPunch(sql, "htn_admin", { requestId: submitted.id, decision: "approve" }),
        /HR_ESCALATION_REQUIRED/,
      );
      const row = (await sql`select status from attendance_requests where id = ${submitted.id}`)[0];
      assert.equal(row.status, "pending");
      const punches = await sql`select id from checkins where user_id = 'htn_eng'`;
      assert.equal(punches.length, 0);
      assert.equal(missedPunchWindowStart() <= cairoDate(), true);
    } finally {
      await pg.close();
    }
  });

  it("keeps GPS required for geofenced punches and maps manual check-ins at the site", async () => {
    const { pg, sql } = await setupTenants();
    try {
      const engine = readFileSync(new URL("../src/lib/server/checkin-engine.ts", import.meta.url), "utf8");
      assert.match(engine, /valid lat\/lng are required/);

      const recent = new Date(Date.now() - 30 * 60 * 1000);
      const submitted = await executeSubmitMissedPunch(sql, "htn_eng", {
        siteId: 1,
        type: "check_in",
        cairoDate: cairoDate(recent),
        cairoTime: new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Cairo",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(recent),
        reason: "Manual morning check-in",
        clientEventId: "miss-map",
      });
      await executeDecideMissedPunch(sql, "htn_admin", { requestId: submitted.id, decision: "approve" });
      const stored = (await sql`select lat, lng, is_manual from checkins where user_id = 'htn_eng'`)[0];
      assert.equal(stored.lat, null);
      assert.equal(stored.lng, null);
      assert.equal(stored.is_manual, true);

      const map = await loadLiveMap(sql, await requireActor(sql, "htn_admin"));
      const site = map.sites.find((s) => s.id === 1);
      const engineer = site?.engineers.find((e) => e.userId === "htn_eng");
      assert.ok(engineer);
      assert.equal(engineer.lat, site.lat);
      assert.equal(engineer.lng, site.lng);
    } finally {
      await pg.close();
    }
  });

  it("keeps Approve on pending review requests and rejected GPS attempts", () => {
    const admin = readFileSync(new URL("../src/components/admin-app.tsx", import.meta.url), "utf8");
    const reviewStart = admin.indexOf("{showReviewRequests && (");
    const rejectedStart = admin.indexOf("{/* Rejected Punch Attempts Section */}");
    const flaggedStart = admin.indexOf("{/* Flagged Checkins Section */}");
    assert.ok(reviewStart >= 0 && rejectedStart > reviewStart && flaggedStart > rejectedStart);
    const reviewSection = admin.slice(reviewStart, rejectedStart);
    const rejectedSection = admin.slice(rejectedStart, flaggedStart);
    assert.match(reviewSection, /approveRequest/);
    assert.match(rejectedSection, /approveRequest/);
    assert.match(rejectedSection, /rejectedBecause/);
    const decide = readFileSync(new URL("../src/lib/server/missed-punch.ts", import.meta.url), "utf8");
    assert.doesNotMatch(decide, /denySelfApproval/);
    const review = readFileSync(new URL("../src/lib/server/admin.ts", import.meta.url), "utf8");
    const reviewFn = review.slice(review.indexOf("export async function executeReviewAttendanceRequest"));
    assert.doesNotMatch(reviewFn.slice(0, reviewFn.indexOf("export const reviewAttendanceRequest")), /denySelfApproval/);
    assert.doesNotMatch(reviewFn.slice(0, reviewFn.indexOf("export const reviewAttendanceRequest")), /Only review requests can be reviewed by admin/);
  });
});
