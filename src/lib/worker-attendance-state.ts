import type { GpsAdvisoryState } from "./geo-advisory.ts";
import { GPS_CONFIG, gpsReadingAgeMs, isGpsReadingStale, type GpsPhase, type GpsReading } from "./gps-acquisition.ts";
import type { GpsPermState } from "./gps-permission.ts";
import type { Pending } from "./offline-queue.ts";
import type { PunchPlan } from "./punch-plan.ts";
import type { AttendanceRequestRow, Site, TimelineEvent } from "./server/types.ts";

export type SyncPresentationState =
  | "idle"
  | "saved_on_device"
  | "waiting_for_connection"
  | "synchronizing"
  | "review_submitted"
  | "accepted_refreshing"
  | "rejected"
  | "session_expired"
  | "requires_attention";

export type AttendanceCardState =
  | "storage_error"
  | "session_expired"
  | "rejected"
  | "review_submitted"
  | "accepted_refreshing"
  | "synchronizing"
  | "waiting_for_connection"
  | "saved_on_device"
  | "refresh_failed"
  | "device_pending"
  | "no_sites"
  | "awaiting_checkout_review"
  | "permission_denied"
  | "permission_missing"
  | "gps_unsupported"
  | "gps_timeout"
  | "gps_acquiring"
  | "ready_check_out"
  | "ready_check_in"
  | "eligible_review"
  | "weak_gps_blocked"
  | "outside_geofence";

export type AttendanceTone = "ok" | "active" | "info" | "warn" | "danger" | "neutral";

export type PrimaryActionKind =
  | "punch_check_in"
  | "punch_check_out"
  | "send_for_approval"
  | "enable_location"
  | "recheck_permission"
  | "retry_gps"
  | "locating"
  | "retry_sync"
  | "dismiss_rejection"
  | "request_review"
  | "view_pending_review"
  | "view_device_approval"
  | "none";

export type SecondaryActionKind =
  | "retry_gps"
  | "request_review"
  | "request_missed_punch"
  | "retry_sync"
  | "dismiss_rejection";

export type GpsPresentationStatus =
  | "permission_missing"
  | "permission_denied"
  | "unsupported"
  | "acquiring"
  | "refining"
  | "timeout"
  | "outside"
  | "weak"
  | "verified"
  | "stale";

export type WorkerAttendanceStateInput = {
  // Server-confirmed HomeData fields
  isCheckedIn: boolean;
  openSiteId: number | null;
  todayHours: number;
  timeline: ReadonlyArray<TimelineEvent>;
  pendingRequests: ReadonlyArray<AttendanceRequestRow>;
  deviceApproved: boolean;
  sitesCount: number;
  assignedSitesCount: number;

  // Stage 1 unified site selection context
  attendanceSite: Site | null;
  recordedShiftSite: Site | null;
  isCrossSiteCheckout: boolean;
  needsVisibleChoice: boolean;

  // GPS & permissions state
  gpsPhase: GpsPhase;
  permState: GpsPermState;
  pos: GpsReading | null;
  distanceMeters: number | null;
  gpsAdvisory: {
    state: GpsAdvisoryState;
    distanceToBoundary: number | null;
    inside: boolean;
    canPunch: boolean;
  };
  nowMs?: number;

  // Existing punch eligibility (from planPunch — presentation-only consumer, never altered)
  plan: PunchPlan;

  // Existing offline queue state (from useAttendanceQueue — never altered)
  queue: {
    item: Pending | undefined;
    busy: boolean;
    storageError: boolean;
    refreshFailed: boolean;
    legacy: boolean;
    blocked: boolean;
    isOnline: boolean;
  };
};

export type WorkerAttendancePresentation = {
  cardState: AttendanceCardState;
  tone: AttendanceTone;
  /** True when a blocking or recovery condition takes visual precedence over ordinary GPS readiness. */
  isBlockedOrRecovering: boolean;
  /** Strictly false whenever blocked/recovering so green "Ready" never conflicts with a disabled action. */
  showGpsReadyBadge: boolean;
  /** Single dominant primary action for the card. */
  primaryAction: {
    kind: PrimaryActionKind;
    disabled: boolean;
  };
  /** Non-competing secondary recovery or alternative actions. */
  secondaryActions: SecondaryActionKind[];

  /** Server-confirmed active shift facts. NEVER inferred from a locally saved offline check-in. */
  activeShift: {
    confirmed: boolean;
    recordedSiteId: number | null;
    recordedSiteName: string | null;
    checkedInAtIso: string | null;
    startTimeUnavailable: boolean;
  };

  /** True when !isCheckedIn and today's confirmed timeline already has a check_out. */
  completedToday: boolean;

  /** Unassigned worker with available sites (informational context). */
  isUnassignedWorker: boolean;

  /** Coexisting supervisor review request facts. */
  supervisorReview: {
    hasPendingCheckIn: boolean;
    hasPendingCheckOut: boolean;
    latestPending: AttendanceRequestRow | null;
  };

  /** Coexisting offline/sync recovery facts (including submitted reviews). */
  sync: {
    state: SyncPresentationState;
    queuedType: "check_in" | "check_out" | null;
    queuedKind: "punch" | "review" | "missed_punch" | null;
    queuedSiteId: number | null;
    savedAt: number | null;
    rejectionCode: string | null;
    dismissible: boolean;
    hasPendingLocalCheckIn: boolean;
    hasPendingLocalCheckOut: boolean;
    legacy: boolean;
  };

  /** Normalized GPS status & measurements. */
  gps: {
    status: GpsPresentationStatus;
    effectiveAdvisoryState: GpsAdvisoryState;
    accuracyMeters: number | null;
    distanceFromCenterMeters: number | null;
    distanceToBoundaryMeters: number | null;
    fixAgeMs: number | null;
    isStale: boolean;
  };
};

function resolveSyncState(
  input: WorkerAttendanceStateInput,
): WorkerAttendancePresentation["sync"] {
  const { queue, isCheckedIn } = input;
  const item = queue.item;
  const receipt = item?.receipt;
  const rejected = receipt?.outcome === "rejected";
  const accepted = receipt?.outcome === "accepted";
  const dismissible = Boolean(rejected && !queue.refreshFailed && !queue.storageError);

  let state: SyncPresentationState = "idle";
  if (queue.storageError) {
    state = "requires_attention";
  } else if (item) {
    if (rejected) {
      state = "rejected";
    } else if (accepted) {
      state = (item.attempt.kind === "review" || item.attempt.kind === "missed_punch") && receipt.code !== "approved"
        ? "review_submitted" : "accepted_refreshing";
    } else if (receipt?.code === "SESSION") {
      state = "session_expired";
    } else if (queue.busy) {
      state = "synchronizing";
    } else if (!queue.isOnline) {
      state = "waiting_for_connection";
    } else if (receipt?.code === "RATE_LIMITED" || item.failures >= 5) {
      state = "requires_attention";
    } else {
      state = "saved_on_device";
    }
  } else if (queue.refreshFailed || queue.legacy) {
    state = "requires_attention";
  }

  const queuedType = item?.attempt.payload.type ?? null;
  const queuedKind = item?.attempt.kind ?? null;
  const queuedSiteId = item?.attempt.payload.siteId ?? null;

  return {
    state,
    queuedType,
    queuedKind,
    queuedSiteId,
    savedAt: item?.savedAt ?? null,
    rejectionCode: receipt?.code ?? null,
    dismissible,
    hasPendingLocalCheckIn: Boolean(!isCheckedIn && queuedType === "check_in" && !rejected),
    hasPendingLocalCheckOut: Boolean(isCheckedIn && queuedType === "check_out" && !rejected),
    legacy: queue.legacy,
  };
}

function resolveGpsPresentation(
  input: WorkerAttendanceStateInput,
): WorkerAttendancePresentation["gps"] {
  const { gpsPhase, permState, pos, distanceMeters, gpsAdvisory, nowMs = Date.now() } = input;
  const isDenied = permState === "denied" || gpsPhase === "denied";
  const isRefining = gpsPhase === "acquiring" && pos != null && pos.accuracy > GPS_CONFIG.goodAccuracyM;
  const fixAgeMs = gpsReadingAgeMs(pos, nowMs);
  const isStale = isGpsReadingStale(pos, nowMs);

  let effectiveAdvisoryState: GpsAdvisoryState;
  if (isDenied) {
    effectiveAdvisoryState = "permission_denied";
  } else if (gpsPhase === "timeout" && !pos) {
    effectiveAdvisoryState = "timeout";
  } else if (isRefining) {
    effectiveAdvisoryState = "refining";
  } else if (!pos) {
    effectiveAdvisoryState = "locating";
  } else {
    effectiveAdvisoryState = gpsAdvisory.state;
  }

  let status: GpsPresentationStatus;
  if (isDenied) {
    status = "permission_denied";
  } else if (gpsPhase === "unsupported") {
    status = "unsupported";
  } else if (permState === "prompt" && !pos) {
    status = "permission_missing";
  } else if (gpsPhase === "timeout" && !pos) {
    status = "timeout";
  } else if (!pos) {
    status = "acquiring";
  } else if (isRefining) {
    status = "refining";
  } else if (gpsAdvisory.state === "outside") {
    status = "outside";
  } else if (
    gpsAdvisory.state === "indoor_review" ||
    gpsAdvisory.state === "insufficient_accuracy"
  ) {
    status = "weak";
  } else if (isStale) {
    status = "stale";
  } else {
    status = "verified";
  }

  return {
    status,
    effectiveAdvisoryState,
    accuracyMeters: pos ? Math.round(pos.accuracy) : null,
    distanceFromCenterMeters: distanceMeters != null ? Math.round(distanceMeters) : null,
    distanceToBoundaryMeters: gpsAdvisory.distanceToBoundary,
    fixAgeMs,
    isStale,
  };
}

/**
 * Pure presentation-state resolver for the worker Today attendance experience.
 *
 * Strictly presentation-only:
 * - Never changes `planPunch` or `evaluateGpsAdvisory` eligibility rules.
 * - Never infers a confirmed active shift from a locally saved offline check-in.
 * - Preserves coexisting facts (e.g., confirmed active shift + pending check-out).
 * - Gives blocking / recovery states strict visual precedence over GPS readiness.
 */
export function resolveWorkerAttendanceState(
  input: WorkerAttendanceStateInput,
): WorkerAttendancePresentation {
  const {
    isCheckedIn,
    openSiteId,
    timeline,
    pendingRequests,
    deviceApproved,
    sitesCount,
    assignedSitesCount,
    attendanceSite,
    recordedShiftSite,
    gpsPhase,
    permState,
    pos,
    distanceMeters,
    gpsAdvisory,
    plan,
    queue,
  } = input;

  // Coexisting Fact A: Server-confirmed active shift ONLY.
  const latestCheckIn = isCheckedIn
    ? timeline.find((e) => e.type === "check_in") ?? null
    : null;
  const checkedInAtIso = isCheckedIn
    ? (latestCheckIn?.actual_time ?? latestCheckIn?.created_at ?? null)
    : null;
  const activeShift = {
    confirmed: isCheckedIn,
    recordedSiteId: isCheckedIn ? openSiteId : null,
    recordedSiteName: isCheckedIn ? (recordedShiftSite?.name ?? latestCheckIn?.site_name ?? null) : null,
    checkedInAtIso,
    startTimeUnavailable: isCheckedIn && checkedInAtIso === null,
  };

  // Coexisting Fact B: Offline / Sync state.
  const sync = resolveSyncState(input);

  // Coexisting Fact C: Completed shift today.
  const completedToday = !isCheckedIn && timeline.some((e) => e.type === "check_out");

  // Coexisting Fact D: Pending supervisor reviews.
  const supervisorReview = {
    hasPendingCheckIn: pendingRequests.some((r) => r.type === "check_in"),
    hasPendingCheckOut: pendingRequests.some((r) => r.type === "check_out"),
    latestPending: pendingRequests[0] ?? null,
  };

  // Coexisting Fact E: GPS / Permission status.
  const gps = resolveGpsPresentation(input);
  const isUnassignedWorker = assignedSitesCount === 0 && sitesCount > 0;

  // Helper to assemble final presentation object.
  const build = (
    cardState: AttendanceCardState,
    tone: AttendanceTone,
    primaryAction: { kind: PrimaryActionKind; disabled: boolean },
    secondaryActions: SecondaryActionKind[],
    opts: { isBlockedOrRecovering: boolean; showGpsReadyBadge: boolean },
  ): WorkerAttendancePresentation => ({
    cardState,
    tone,
    isBlockedOrRecovering: opts.isBlockedOrRecovering,
    showGpsReadyBadge: opts.showGpsReadyBadge,
    primaryAction,
    secondaryActions,
    activeShift,
    completedToday,
    isUnassignedWorker,
    supervisorReview,
    sync,
    gps,
  });

  // ── Precedence 1–8: Offline queue, session, rejection, and storage recovery ──
  if (queue.storageError) {
    return build(
      "storage_error",
      "danger",
      { kind: "retry_sync", disabled: queue.busy },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sync.state === "session_expired") {
    return build(
      "session_expired",
      "danger",
      { kind: "retry_sync", disabled: queue.busy },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sync.state === "rejected") {
    return build(
      "rejected",
      "danger",
      {
        kind: sync.dismissible ? "dismiss_rejection" : "retry_sync",
        disabled: queue.busy,
      },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sync.state === "accepted_refreshing" || sync.state === "review_submitted") {
    return build(
      sync.state,
      "info",
      { kind: "retry_sync", disabled: queue.busy },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sync.state === "synchronizing") {
    return build(
      "synchronizing",
      "info",
      { kind: "retry_sync", disabled: true },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sync.state === "waiting_for_connection") {
    return build(
      "waiting_for_connection",
      "warn",
      { kind: "retry_sync", disabled: queue.busy },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sync.state === "saved_on_device" || (queue.item && sync.state === "requires_attention")) {
    return build(
      "saved_on_device",
      "warn",
      { kind: "retry_sync", disabled: queue.busy },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (queue.refreshFailed) {
    return build(
      "refresh_failed",
      "warn",
      { kind: "retry_sync", disabled: queue.busy },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }

  // ── Precedence 9–11: Account/Device gate, no sites, pending check-out review ──
  if (!deviceApproved) {
    return build(
      "device_pending",
      "warn",
      { kind: "view_device_approval", disabled: true },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (sitesCount === 0 || !attendanceSite) {
    return build(
      "no_sites",
      "neutral",
      { kind: "none", disabled: true },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (plan.mode === "waiting") {
    return build(
      "awaiting_checkout_review",
      "warn",
      { kind: "view_pending_review", disabled: true },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }

  // ── Precedence 12–16: Location permission & GPS acquisition ──
  if (permState === "denied" || gpsPhase === "denied") {
    return build(
      "permission_denied",
      "danger",
      { kind: "recheck_permission", disabled: false },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (gpsPhase === "unsupported") {
    return build(
      "gps_unsupported",
      "danger",
      { kind: "request_review", disabled: queue.blocked },
      [],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (permState === "prompt" && !pos) {
    return build(
      "permission_missing",
      "info",
      { kind: "enable_location", disabled: false },
      [],
      { isBlockedOrRecovering: false, showGpsReadyBadge: false },
    );
  }
  if (gpsPhase === "timeout" && !pos) {
    return build(
      "gps_timeout",
      "danger",
      { kind: "retry_gps", disabled: false },
      ["request_review", "request_missed_punch"],
      { isBlockedOrRecovering: true, showGpsReadyBadge: false },
    );
  }
  if (!pos || (gpsPhase === "acquiring" && pos.accuracy > GPS_CONFIG.goodAccuracyM &&
      !(plan.mode === "direct" && distanceMeters != null && attendanceSite && distanceMeters <= attendanceSite.radius_meters))) {
    return build(
      "gps_acquiring",
      "info",
      { kind: "locating", disabled: true },
      [],
      { isBlockedOrRecovering: false, showGpsReadyBadge: false },
    );
  }

  // ── Precedence 17–21: Live GPS evaluated against unchanged planPunch eligibility ──
  if (plan.mode === "direct") {
    const isCheckout = plan.type === "check_out";
    return build(
      isCheckout ? "ready_check_out" : "ready_check_in",
      isCheckout ? "active" : "ok",
      {
        kind: isCheckout ? "punch_check_out" : "punch_check_in",
        disabled: queue.blocked,
      },
      [
        ...(gps.isStale || gpsAdvisory.state !== "ready" ? (["retry_gps"] as const) : []),
        "request_missed_punch",
      ],
      {
        isBlockedOrRecovering: false,
        showGpsReadyBadge: gpsAdvisory.state === "ready" && !gps.isStale && !queue.blocked,
      },
    );
  }

  if (plan.mode === "pending") {
    // Weak GPS touching site OR check-out following a pending check-in review:
    // ONE clear recommended primary action (send_for_approval); Retry GPS & custom review are secondary.
    return build(
      "eligible_review",
      "warn",
      { kind: "send_for_approval", disabled: queue.blocked },
      ["retry_gps", "request_review"],
      { isBlockedOrRecovering: false, showGpsReadyBadge: false },
    );
  }

  if (
    gpsAdvisory.state === "indoor_review" ||
    gpsAdvisory.state === "insufficient_accuracy"
  ) {
    // Weak GPS where planPunch is blocked -> Retry GPS is the single primary action; review is secondary.
    return build(
      "weak_gps_blocked",
      "warn",
      { kind: "retry_gps", disabled: false },
      ["request_review"],
      { isBlockedOrRecovering: false, showGpsReadyBadge: false },
    );
  }

  return build(
    "outside_geofence",
    "danger",
    { kind: "retry_gps", disabled: false },
    ["request_missed_punch"],
    { isBlockedOrRecovering: false, showGpsReadyBadge: false },
  );
}
