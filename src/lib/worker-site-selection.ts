import { haversineMeters } from "./geo.ts";
import type { AssignmentRow, Site } from "./server/types.ts";

export type SiteChoiceScope = {
  tenantId: number;
  userId: string;
  day: string;
};

export type ScopedSiteChoice = SiteChoiceScope & {
  siteId: number;
};

export type SiteSelectionSource =
  | "active_shift"
  | "cross_site_checkout"
  | "manual"
  | "single_assignment"
  | "nearest_suggestion"
  | "fallback"
  | "none";

export type PendingAttendanceTarget = {
  type: "check_in" | "check_out";
  siteId: number;
};

export type WorkerSiteSelectionInput = {
  scope: SiteChoiceScope;
  sites: Site[];
  todayAssign: AssignmentRow[];
  isCheckedIn: boolean;
  openSiteId: number | null;
  pos: { lat: number; lng: number } | null;
  manualChoice: ScopedSiteChoice | null;
  checkoutOverride: ScopedSiteChoice | null;
  browseChoice: ScopedSiteChoice | null;
  /** Authoritative site from an unresolved IndexedDB attendance attempt (survives app reload). */
  pendingAttempt?: PendingAttendanceTarget | null;
  /** Non-null while a submission or confirmation is in progress so GPS updates cannot switch the target site. */
  lockedAttendanceSiteId: number | null;
};

export type ResolvedWorkerSiteContext = {
  /** Available sites sorted by distance when GPS is present, otherwise original server order. */
  sitesByDistance: Site[];
  /** Nearest available site when GPS is present, else null. */
  nearestSite: Site | null;
  /** Recorded check-in site for an active shift when present in `sites`, else null. */
  recordedShiftSite: Site | null;
  /** Authoritative site targeted by attendance actions (check-in / check-out / review / map). */
  attendanceSite: Site | null;
  /** How `attendanceSite` was determined. */
  attendanceSource: SiteSelectionSource;
  /** True when checked in and the worker explicitly chose to check out from a different site than `recordedShiftSite`. */
  isCrossSiteCheckout: boolean;
  /** True when multiple eligible sites exist and no explicit choice has been made yet. */
  needsVisibleChoice: boolean;
  /** Site used for Today's assignments, Tasks, Reports, Expenses, Blockers, and shortcuts. */
  workSite: Site | null;
  /** Today's assignments corresponding to `attendanceSite` (always matches the attendance card). */
  attendanceSiteAssignments: AssignmentRow[];
  /** Today's assignments corresponding to `workSite` (matches Workspace & shortcuts). */
  selectedSiteAssignments: AssignmentRow[];
  /** Today's assignments for sites other than `workSite` so workers can discover them. */
  otherAssignments: AssignmentRow[];
  /** True if a manual choice existed for this scope, but that site is no longer in `sites`. */
  staleManualChoiceCleared: boolean;
  /** True if `isCheckedIn` and `openSiteId` is set, but that site is missing/inactive in `sites`. */
  recordedSiteUnavailable: boolean;
};

export const MANUAL_SITE_STORAGE_KEY = "htn_worker_manual_site_v1";

export function matchesSiteScope(
  choice: ScopedSiteChoice | null | undefined,
  scope: SiteChoiceScope,
): choice is ScopedSiteChoice {
  return (
    choice != null &&
    choice.tenantId === scope.tenantId &&
    choice.userId === scope.userId &&
    choice.day === scope.day &&
    Number.isFinite(choice.siteId)
  );
}

export function createScopedSiteChoice(
  scope: SiteChoiceScope,
  siteId: number,
): ScopedSiteChoice {
  return {
    tenantId: scope.tenantId,
    userId: scope.userId,
    day: scope.day,
    siteId,
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readScopedSiteChoice(
  storage: StorageLike | null | undefined,
  scope: SiteChoiceScope,
  key: string = MANUAL_SITE_STORAGE_KEY,
): ScopedSiteChoice | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ScopedSiteChoice> | null;
    if (
      !parsed ||
      typeof parsed.tenantId !== "number" ||
      typeof parsed.userId !== "string" ||
      typeof parsed.day !== "string" ||
      typeof parsed.siteId !== "number"
    ) {
      return null;
    }
    const candidate: ScopedSiteChoice = {
      tenantId: parsed.tenantId,
      userId: parsed.userId,
      day: parsed.day,
      siteId: parsed.siteId,
    };
    return matchesSiteScope(candidate, scope) ? candidate : null;
  } catch {
    return null;
  }
}

export function writeScopedSiteChoice(
  storage: StorageLike | null | undefined,
  choice: ScopedSiteChoice | null,
  key: string = MANUAL_SITE_STORAGE_KEY,
): void {
  if (!storage) return;
  try {
    if (!choice) {
      storage.removeItem(key);
      return;
    }
    storage.setItem(key, JSON.stringify(choice));
  } catch {
    /* Storage disabled or quota exceeded; keep in-memory state only. */
  }
}

export function sortSitesByDistance(
  sites: Site[],
  pos: { lat: number; lng: number } | null,
): Site[] {
  if (!pos) return sites;
  return [...sites].sort((a, b) => {
    const diff =
      haversineMeters(pos.lat, pos.lng, a.lat, a.lng) -
      haversineMeters(pos.lat, pos.lng, b.lat, b.lng);
    if (diff !== 0) return diff;
    return a.id - b.id;
  });
}

export function resolveShortcutSiteId(
  preferredSiteId: number | null,
  eligibleSites: ReadonlyArray<{ id: number }>,
): number | null {
  if (!eligibleSites.length) return null;
  if (preferredSiteId != null && eligibleSites.some((s) => s.id === preferredSiteId)) {
    return preferredSiteId;
  }
  return eligibleSites[0].id;
}

export function resolveWorkerSiteSelection(
  input: WorkerSiteSelectionInput,
): ResolvedWorkerSiteContext {
  const {
    scope,
    sites,
    todayAssign,
    isCheckedIn,
    openSiteId,
    pos,
    manualChoice,
    checkoutOverride,
    browseChoice,
    pendingAttempt = null,
    lockedAttendanceSiteId,
  } = input;

  const sitesByDistance = sortSitesByDistance(sites, pos);
  const nearestSite = pos && sitesByDistance.length > 0 ? sitesByDistance[0] : null;
  const findSite = (id: number | null | undefined) =>
    id != null ? sites.find((s) => s.id === id) ?? null : null;

  const scopedManual = matchesSiteScope(manualChoice, scope) ? manualChoice : null;
  const manualSite = scopedManual ? findSite(scopedManual.siteId) : null;
  const staleManualChoiceCleared = scopedManual !== null && manualSite === null;

  const recordedShiftSite = isCheckedIn ? findSite(openSiteId) : null;
  const recordedSiteUnavailable = isCheckedIn && openSiteId != null && recordedShiftSite === null;

  if (sites.length === 0) {
    return {
      sitesByDistance,
      nearestSite: null,
      recordedShiftSite: null,
      attendanceSite: null,
      attendanceSource: "none",
      isCrossSiteCheckout: false,
      needsVisibleChoice: false,
      workSite: null,
      attendanceSiteAssignments: [],
      selectedSiteAssignments: [],
      otherAssignments: todayAssign,
      staleManualChoiceCleared,
      recordedSiteUnavailable,
    };
  }

  const assignedIdSet = new Set(todayAssign.map((a) => a.site_id));
  const assignedSites = sites.filter((s) => assignedIdSet.has(s.id));

  let attendanceSite: Site | null = null;
  let attendanceSource: SiteSelectionSource = "none";
  let isCrossSiteCheckout = false;
  let needsVisibleChoice = false;

  if (isCheckedIn) {
    const scopedOverride = matchesSiteScope(checkoutOverride, scope) ? checkoutOverride : null;
    const overrideSite =
      scopedOverride && scopedOverride.siteId !== openSiteId
        ? findSite(scopedOverride.siteId)
        : null;

    if (overrideSite) {
      attendanceSite = overrideSite;
      attendanceSource = "cross_site_checkout";
      isCrossSiteCheckout = true;
    } else if (recordedShiftSite) {
      attendanceSite = recordedShiftSite;
      attendanceSource = "active_shift";
    } else if (manualSite) {
      attendanceSite = manualSite;
      attendanceSource = "manual";
    } else if (assignedSites.length === 1) {
      attendanceSite = assignedSites[0];
      attendanceSource = "single_assignment";
    } else if (nearestSite) {
      attendanceSite = nearestSite;
      attendanceSource = "nearest_suggestion";
      needsVisibleChoice = sites.length > 1;
    } else {
      attendanceSite = sites[0];
      attendanceSource = "fallback";
      needsVisibleChoice = sites.length > 1;
    }
  } else {
    const candidatePool = assignedSites.length > 0 ? assignedSites : sites;
    if (manualSite && candidatePool.some((s) => s.id === manualSite.id)) {
      attendanceSite = manualSite;
      attendanceSource = "manual";
    } else if (assignedSites.length === 1) {
      attendanceSite = assignedSites[0];
      attendanceSource = "single_assignment";
    } else if (candidatePool.length === 1) {
      attendanceSite = candidatePool[0];
      attendanceSource = "fallback";
    } else if (pos) {
      const nearestCandidate = sortSitesByDistance(candidatePool, pos)[0];
      attendanceSite = nearestCandidate ?? candidatePool[0];
      attendanceSource = "nearest_suggestion";
      needsVisibleChoice = true;
    } else {
      attendanceSite = candidatePool[0];
      attendanceSource = "fallback";
      needsVisibleChoice = true;
    }
  }

  // An unresolved attempt already persisted in IndexedDB is authoritative for
  // the attendance target across app reloads (e.g. an offline cross-site check-out).
  const pendingSite = pendingAttempt ? findSite(pendingAttempt.siteId) : null;
  if (pendingSite) {
    attendanceSite = pendingSite;
    needsVisibleChoice = false;
    if (isCheckedIn && recordedShiftSite && pendingAttempt?.type === "check_out") {
      if (pendingSite.id !== recordedShiftSite.id) {
        attendanceSource = "cross_site_checkout";
        isCrossSiteCheckout = true;
      } else {
        attendanceSource = "active_shift";
        isCrossSiteCheckout = false;
      }
    } else if (!isCheckedIn) {
      attendanceSource = "manual";
    }
  } else if (lockedAttendanceSiteId != null) {
    // Freeze target site while a submission or confirmation is in progress so
    // arriving GPS updates cannot switch the site underneath the worker.
    const lockedSite = findSite(lockedAttendanceSiteId);
    if (lockedSite && lockedSite.id !== attendanceSite?.id) {
      attendanceSite = lockedSite;
      if (isCheckedIn && recordedShiftSite && lockedSite.id === recordedShiftSite.id) {
        attendanceSource = "active_shift";
        isCrossSiteCheckout = false;
      } else if (isCheckedIn && recordedShiftSite && lockedSite.id !== recordedShiftSite.id) {
        attendanceSource = "cross_site_checkout";
        isCrossSiteCheckout = true;
      }
    }
  }

  // Work context site: matches attendanceSite unless checked in and explicitly browsing another site.
  const scopedBrowse = isCheckedIn && matchesSiteScope(browseChoice, scope) ? browseChoice : null;
  const browseSite = scopedBrowse ? findSite(scopedBrowse.siteId) : null;
  const workSite = isCheckedIn ? (browseSite ?? attendanceSite) : attendanceSite;

  const attendanceSiteAssignments = attendanceSite
    ? todayAssign.filter((a) => a.site_id === attendanceSite.id)
    : [];
  const selectedSiteAssignments = workSite
    ? todayAssign.filter((a) => a.site_id === workSite.id)
    : [];
  const otherAssignments = attendanceSite
    ? todayAssign.filter((a) => a.site_id !== attendanceSite.id)
    : todayAssign;

  return {
    sitesByDistance,
    nearestSite,
    recordedShiftSite,
    attendanceSite,
    attendanceSource,
    isCrossSiteCheckout,
    needsVisibleChoice,
    workSite,
    attendanceSiteAssignments,
    selectedSiteAssignments,
    otherAssignments,
    staleManualChoiceCleared,
    recordedSiteUnavailable,
  };
}
