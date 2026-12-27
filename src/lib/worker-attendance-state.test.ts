import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateGpsAdvisory } from "./geo-advisory.ts";
import { planPunch } from "./punch-plan.ts";
import {
  resolveWorkerAttendanceState,
  type WorkerAttendanceStateInput,
} from "./worker-attendance-state.ts";
import type { Pending } from "./offline-queue.ts";
import type { AttendanceRequestRow, Site, TimelineEvent } from "./server/types.ts";

const NOW = Date.parse("2026-12-25T10:00:00.000Z");

const ATLAS: Site = {
  id: 101,
  name: "Atlas Tower",
  address: "New Cairo",
  lat: 30.0444,
  lng: 31.2357,
  radius_meters: 100,
  active: true,
};

const DELTA: Site = {
  id: 102,
  name: "Delta Plaza",
  address: "Nasr City",
  lat: 30.0626,
  lng: 31.3348,
  radius_meters: 120,
  active: true,
};

function makePos(accuracy = 12, ageMs = 2_000) {
  return {
    lat: ATLAS.lat,
    lng: ATLAS.lng,
    accuracy,
    mock: false,
    altitude: null,
    speed: null,
    gpsFixAt: new Date(NOW - ageMs).toISOString(),
  };
}

function makePending(
  type: "check_in" | "check_out",
  opts: {
    siteId?: number;
    kind?: "punch" | "review";
    receipt?: Pending["receipt"];
    failures?: number;
  } = {},
): Pending {
  const siteId = opts.siteId ?? ATLAS.id;
  const base = {
    tenantId: 1,
    userId: "worker-1",
    savedAt: NOW - 30_000,
    failures: opts.failures ?? 0,
    retryAt: 0,
    receipt: opts.receipt,
  };
  if (opts.kind === "review") {
    return {
      ...base,
      attempt: {
        tenantId: 1,
        userId: "worker-1",
        kind: "review",
        payload: {
          siteId,
          type,
          lat: ATLAS.lat,
          lng: ATLAS.lng,
          accuracy: 110,
          distanceMeters: 20,
          advisoryState: "indoor_review",
          reason: "Indoor GPS weak",
          deviceId: "dev-1",
          clientEventId: "11111111-1111-4111-8111-111111111111",
        },
      },
    };
  }
  return {
    ...base,
    attempt: {
      tenantId: 1,
      userId: "worker-1",
      kind: "punch",
      payload: {
        siteId,
        lat: ATLAS.lat,
        lng: ATLAS.lng,
        accuracy: 12,
        type,
        deviceId: "dev-1",
        clientEventId: "11111111-1111-4111-8111-111111111111",
      },
    },
  };
}

function makeInput(
  overrides: Partial<Omit<WorkerAttendanceStateInput, "gpsAdvisory" | "plan">> & {
    distanceMeters?: number | null;
  } = {},
): WorkerAttendanceStateInput {
  const isCheckedIn = overrides.isCheckedIn ?? false;
  const pendingRequests = overrides.pendingRequests ?? [];
  const attendanceSite =
    "attendanceSite" in overrides ? (overrides.attendanceSite ?? null) : ATLAS;
  const pos = "pos" in overrides ? (overrides.pos ?? null) : makePos(12);
  const distanceMeters =
    "distanceMeters" in overrides ? (overrides.distanceMeters ?? null) : pos ? 15 : null;
  const gpsAdvisory = evaluateGpsAdvisory(
    distanceMeters,
    attendanceSite?.radius_meters ?? 50,
    pos?.accuracy,
  );
  const plan = planPunch({
    isCheckedIn,
    pending: [...pendingRequests],
    state: gpsAdvisory.state,
    canPunch: gpsAdvisory.canPunch,
    distance: distanceMeters,
    radius: attendanceSite?.radius_meters ?? 50,
    accuracy: pos?.accuracy ?? null,
    mock: pos?.mock,
  });

  return {
    isCheckedIn,
    openSiteId: overrides.openSiteId ?? (isCheckedIn ? ATLAS.id : null),
    todayHours: overrides.todayHours ?? 0,
    timeline: overrides.timeline ?? [],
    pendingRequests,
    deviceApproved: overrides.deviceApproved ?? true,
    sitesCount: overrides.sitesCount ?? 1,
    assignedSitesCount: overrides.assignedSitesCount ?? 1,
    attendanceSite,
    recordedShiftSite: overrides.recordedShiftSite ?? (isCheckedIn ? ATLAS : null),
    isCrossSiteCheckout: overrides.isCrossSiteCheckout ?? false,
    needsVisibleChoice: overrides.needsVisibleChoice ?? false,
    gpsPhase: overrides.gpsPhase ?? (pos ? "settled" : "idle"),
    permState: overrides.permState ?? (pos ? "granted" : "unknown"),
    pos,
    distanceMeters,
    gpsAdvisory,
    nowMs: overrides.nowMs ?? NOW,
    plan,
    queue: overrides.queue ?? {
      item: undefined,
      busy: false,
      storageError: false,
      refreshFailed: false,
      legacy: false,
      blocked: false,
      isOnline: true,
    },
  };
}

describe("resolveWorkerAttendanceState (presentation-only resolver)", () => {
  it("allows an in-site 110m fix during refinement without claiming precise GPS", () => {
    const result = resolveWorkerAttendanceState(makeInput({ pos: makePos(110), gpsPhase: "acquiring" }));
    assert.equal(result.cardState, "ready_check_in");
    assert.equal(result.primaryAction.kind, "punch_check_in");
    assert.equal(result.showGpsReadyBadge, false);
  });

  it("separates submission of a review from approval while refreshing", () => {
    for (const code of ["pending", "approved"]) {
      const item = makePending("check_in", { kind: "review",
        receipt: { clientEventId: "receipt", outcome: "accepted", code } });
      const result = resolveWorkerAttendanceState(makeInput({
        queue: { ...makeInput().queue, item, blocked: true, refreshFailed: true }
      }));
      assert.equal(result.cardState, code === "pending" ? "review_submitted" : "accepted_refreshing");
      assert.equal(result.activeShift.confirmed, false);
      assert.equal(result.primaryAction.kind, "retry_sync");
    }
  });

  it("previously denied permission NEVER shows Locating even when gpsPhase is idle and pos is null", () => {
    const res = resolveWorkerAttendanceState(
      makeInput({
        permState: "denied",
        gpsPhase: "idle",
        pos: null,
        distanceMeters: null,
      }),
    );

    assert.equal(res.cardState, "permission_denied");
    assert.equal(res.gps.status, "permission_denied");
    assert.equal(res.gps.effectiveAdvisoryState, "permission_denied");
    assert.equal(res.primaryAction.kind, "recheck_permission");
    assert.equal(res.primaryAction.disabled, false);
    assert.equal(res.showGpsReadyBadge, false);
  });

  it("missing location permission (prompt) shows Enable location as single primary action", () => {
    const res = resolveWorkerAttendanceState(
      makeInput({ permState: "prompt", gpsPhase: "idle", pos: null, distanceMeters: null }),
    );

    assert.equal(res.cardState, "permission_missing");
    assert.equal(res.primaryAction.kind, "enable_location");
    assert.deepEqual(res.secondaryActions, []);
  });

  it("weak GPS touching site shows ONE primary action (send_for_approval) and keeps Retry GPS + review secondary", () => {
    // Above the default 150m tenant cap.
    const res = resolveWorkerAttendanceState(
      makeInput({ pos: makePos(160), distanceMeters: 20 }),
    );

    assert.equal(res.cardState, "eligible_review");
    assert.equal(res.primaryAction.kind, "send_for_approval");
    assert.equal(res.primaryAction.disabled, false);
    assert.deepEqual(res.secondaryActions, ["retry_gps", "request_review"]);
    assert.equal(res.showGpsReadyBadge, false);
  });

  it("weak GPS not touching site (blocked) shows ONE primary action (retry_gps) and keeps review secondary", () => {
    // R=100, D=2500, A=2000 -> D - A = 500 > R -> planPunch returns mode: "blocked"
    const res = resolveWorkerAttendanceState(
      makeInput({ pos: makePos(2000), distanceMeters: 2500 }),
    );

    assert.equal(res.cardState, "weak_gps_blocked");
    assert.equal(res.primaryAction.kind, "retry_gps");
    assert.deepEqual(res.secondaryActions, ["request_review"]);
    assert.equal(res.showGpsReadyBadge, false);
  });

  it("offline / queued check-in NEVER appears as a confirmed active shift across all sync phases", () => {
    const cases: {
      label: string;
      queue: WorkerAttendanceStateInput["queue"];
      expectedCard: string;
      expectedSync: string;
    }[] = [
      {
        label: "waiting for connection (offline)",
        queue: {
          item: makePending("check_in"),
          busy: false,
          storageError: false,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: false,
        },
        expectedCard: "waiting_for_connection",
        expectedSync: "waiting_for_connection",
      },
      {
        label: "saved on device (online retry pending)",
        queue: {
          item: makePending("check_in"),
          busy: false,
          storageError: false,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: true,
        },
        expectedCard: "saved_on_device",
        expectedSync: "saved_on_device",
      },
      {
        label: "synchronizing",
        queue: {
          item: makePending("check_in"),
          busy: true,
          storageError: false,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: true,
        },
        expectedCard: "synchronizing",
        expectedSync: "synchronizing",
      },
      {
        label: "accepted and awaiting refresh",
        queue: {
          item: makePending("check_in", {
            receipt: {
              clientEventId: "11111111-1111-4111-8111-111111111111",
              outcome: "accepted",
            },
          }),
          busy: false,
          storageError: false,
          refreshFailed: true,
          legacy: false,
          blocked: true,
          isOnline: true,
        },
        expectedCard: "accepted_refreshing",
        expectedSync: "accepted_refreshing",
      },
      {
        label: "rejected check-in",
        queue: {
          item: makePending("check_in", {
            receipt: {
              clientEventId: "11111111-1111-4111-8111-111111111111",
              outcome: "rejected",
              code: "OUTSIDE_RADIUS",
            },
          }),
          busy: false,
          storageError: false,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: true,
        },
        expectedCard: "rejected",
        expectedSync: "rejected",
      },
    ];

    for (const c of cases) {
      const res = resolveWorkerAttendanceState(
        makeInput({ isCheckedIn: false, queue: c.queue }),
      );
      assert.equal(res.activeShift.confirmed, false, `${c.label}: offline check-in must NEVER appear confirmed`);
      assert.equal(res.cardState, c.expectedCard, `${c.label}: cardState`);
      assert.equal(res.sync.state, c.expectedSync, `${c.label}: sync.state`);
      assert.equal(res.showGpsReadyBadge, false, `${c.label}: must not show Ready badge while recovering`);
    }
  });

  it("preserves coexisting confirmed active shift AND pending offline check-out together", () => {
    const checkInEv: TimelineEvent = {
      id: 1,
      type: "check_in",
      distance_meters: 10,
      status: "inside",
      flagged: false,
      flag_reason: null,
      created_at: "2026-12-25T07:30:00.000Z",
      actual_time: "2026-12-25T07:30:00.000Z",
      site_name: ATLAS.name,
      site_id: ATLAS.id,
    };

    const res = resolveWorkerAttendanceState(
      makeInput({
        isCheckedIn: true,
        openSiteId: ATLAS.id,
        recordedShiftSite: ATLAS,
        attendanceSite: DELTA,
        isCrossSiteCheckout: true,
        timeline: [checkInEv],
        queue: {
          item: makePending("check_out", { siteId: DELTA.id }),
          busy: false,
          storageError: false,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: false,
        },
      }),
    );

    assert.equal(res.activeShift.confirmed, true);
    assert.equal(res.activeShift.recordedSiteName, "Atlas Tower");
    assert.equal(res.activeShift.checkedInAtIso, "2026-12-25T07:30:00.000Z");
    assert.equal(res.sync.state, "waiting_for_connection");
    assert.equal(res.sync.hasPendingLocalCheckOut, true);
    assert.equal(res.sync.queuedSiteId, DELTA.id);
    assert.equal(res.cardState, "waiting_for_connection");
    assert.equal(res.showGpsReadyBadge, false);
  });

  it("blocking states (device pending, session expired, storage error, pending checkout review, no sites) take visual precedence over Ready GPS", () => {
    const devicePending = resolveWorkerAttendanceState(makeInput({ deviceApproved: false }));
    assert.equal(devicePending.cardState, "device_pending");
    assert.equal(devicePending.showGpsReadyBadge, false);

    const noSites = resolveWorkerAttendanceState(
      makeInput({ sitesCount: 0, assignedSitesCount: 0, attendanceSite: null }),
    );
    assert.equal(noSites.cardState, "no_sites");
    assert.equal(noSites.showGpsReadyBadge, false);

    const sessionExpired = resolveWorkerAttendanceState(
      makeInput({
        queue: {
          item: makePending("check_in", {
            receipt: {
              clientEventId: "11111111-1111-4111-8111-111111111111",
              outcome: "retry",
              code: "SESSION",
            },
          }),
          busy: false,
          storageError: false,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: true,
        },
      }),
    );
    assert.equal(sessionExpired.cardState, "session_expired");
    assert.equal(sessionExpired.showGpsReadyBadge, false);

    const storageError = resolveWorkerAttendanceState(
      makeInput({
        queue: {
          item: undefined,
          busy: false,
          storageError: true,
          refreshFailed: false,
          legacy: false,
          blocked: true,
          isOnline: true,
        },
      }),
    );
    assert.equal(storageError.cardState, "storage_error");
    assert.equal(storageError.showGpsReadyBadge, false);

    const pendingOutReq: AttendanceRequestRow = {
      id: 7,
      user_id: "worker-1",
      site_id: ATLAS.id,
      site_name: ATLAS.name,
      type: "check_out",
      attempted_at: "2026-12-25T09:50:00.000Z",
      advisory_state: "indoor_review",
      reason: "Basement exit",
      device_id: "dev-1",
      status: "pending",
      created_at: "2026-12-25T09:50:00.000Z",
    };
    const waitingOut = resolveWorkerAttendanceState(
      makeInput({ isCheckedIn: true, pendingRequests: [pendingOutReq] }),
    );
    assert.equal(waitingOut.cardState, "awaiting_checkout_review");
    assert.equal(waitingOut.activeShift.confirmed, true);
    assert.equal(waitingOut.supervisorReview.hasPendingCheckOut, true);
    assert.equal(waitingOut.showGpsReadyBadge, false);
  });

  it("handles overnight active shift without inventing a start timestamp", () => {
    const res = resolveWorkerAttendanceState(
      makeInput({ isCheckedIn: true, openSiteId: ATLAS.id, timeline: [] }),
    );

    assert.equal(res.activeShift.confirmed, true);
    assert.equal(res.activeShift.checkedInAtIso, null);
    assert.equal(res.activeShift.startTimeUnavailable, true);
    assert.equal(res.cardState, "ready_check_out");
    assert.equal(res.primaryAction.kind, "punch_check_out");
  });

  it("covers timeout, outside geofence, completed today, unassigned worker, and stale GPS", () => {
    const timeout = resolveWorkerAttendanceState(
      makeInput({ gpsPhase: "timeout", permState: "granted", pos: null, distanceMeters: null }),
    );
    assert.equal(timeout.cardState, "gps_timeout");
    assert.equal(timeout.primaryAction.kind, "retry_gps");
    assert.deepEqual(timeout.secondaryActions, ["request_review", "request_missed_punch"]);

    const outside = resolveWorkerAttendanceState(
      makeInput({ pos: makePos(10), distanceMeters: 400 }),
    );
    assert.equal(outside.cardState, "outside_geofence");
    assert.equal(outside.primaryAction.kind, "retry_gps");
    assert.deepEqual(outside.secondaryActions, ["request_missed_punch"]);

    const completed = resolveWorkerAttendanceState(
      makeInput({
        isCheckedIn: false,
        assignedSitesCount: 0,
        sitesCount: 2,
        pos: makePos(10, 90_000), // 90s old -> stale
        timeline: [
          {
            id: 2,
            type: "check_out",
            distance_meters: 10,
            status: "inside",
            flagged: false,
            flag_reason: null,
            created_at: "2026-12-25T09:00:00.000Z",
            site_name: ATLAS.name,
            site_id: ATLAS.id,
          },
        ],
      }),
    );
    assert.equal(completed.completedToday, true);
    assert.equal(completed.isUnassignedWorker, true);
    assert.equal(completed.gps.isStale, true);
    assert.equal(completed.cardState, "ready_check_in");
    assert.deepEqual(completed.secondaryActions, ["retry_gps", "request_missed_punch"]);
  });

  it("does not restore a closed shift after a rejected notice is dismissed", () => {
    const rejected = resolveWorkerAttendanceState(makeInput({
      isCheckedIn: false,
      pendingRequests: [],
      queue: {
        ...makeInput().queue,
        item: makePending("check_out", {
          kind: "review",
          receipt: { clientEventId: "late-out", outcome: "rejected", code: "NOT_CHECKED_IN" },
        }),
        blocked: true,
      },
    }));
    assert.equal(rejected.cardState, "rejected");
    assert.equal(rejected.activeShift.confirmed, false);

    const dismissed = resolveWorkerAttendanceState(makeInput({
      isCheckedIn: false,
      pendingRequests: [],
    }));
    assert.equal(dismissed.activeShift.confirmed, false);
    assert.equal(dismissed.cardState, "ready_check_in");
    assert.equal(dismissed.supervisorReview.hasPendingCheckOut, false);
  });
});
