import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createScopedSiteChoice,
  matchesSiteScope,
  readScopedSiteChoice,
  resolveShortcutSiteId,
  resolveWorkerSiteSelection,
  writeScopedSiteChoice,
  type SiteChoiceScope,
} from "./worker-site-selection.ts";
import type { AssignmentRow, Site } from "./server/types.ts";

const ATLAS_TOWER: Site = {
  id: 101,
  name: "Atlas Tower",
  address: "New Cairo",
  lat: 30.0444,
  lng: 31.2357,
  radius_meters: 100,
  active: true,
  group_id: 1,
  group_name: "Cairo East",
};

const DELTA_PLAZA: Site = {
  id: 102,
  name: "Delta Plaza",
  address: "Nasr City",
  lat: 30.0626,
  lng: 31.3348,
  radius_meters: 120,
  active: true,
  group_id: 1,
  group_name: "Cairo East",
};

const HORIZON_HUB: Site = {
  id: 103,
  name: "Horizon Hub",
  address: "Smart Village",
  lat: 30.0715,
  lng: 31.0185,
  radius_meters: 150,
  active: true,
  group_id: 2,
  group_name: "Cairo West",
};

const ATLAS_ASSIGNMENT: AssignmentRow = {
  id: 1,
  site_id: ATLAS_TOWER.id,
  site_name: ATLAS_TOWER.name,
  task: "Install CCTV cameras on Floor 3 (Atlas)",
  notes: null,
  status: "published",
  start_date: "2026-12-25",
  end_date: "2026-12-25",
};

const DELTA_ASSIGNMENT: AssignmentRow = {
  id: 2,
  site_id: DELTA_PLAZA.id,
  site_name: DELTA_PLAZA.name,
  task: "Commission access gates (Delta)",
  notes: null,
  status: "published",
  start_date: "2026-12-25",
  end_date: "2026-12-25",
};

const SCOPE_DAY1: SiteChoiceScope = {
  tenantId: 1,
  userId: "worker-1",
  day: "2026-12-25",
};

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe("worker site selection — discovery regression & priority rules", () => {
  it("reproduces discovery case: Atlas Tower first assignment, Delta Plaza nearest, explicit selection survives GPS updates", () => {
    const sites = [ATLAS_TOWER, DELTA_PLAZA];
    const todayAssign = [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT];

    // Step 1: GPS arrives near Delta Plaza, no explicit choice yet.
    const initial = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites,
      todayAssign,
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });

    // Nearest site (Delta Plaza) is suggested visibly, and attendance, work,
    // assignment, and shortcut context ALL agree on Delta Plaza (not Atlas Tower!).
    assert.equal(initial.attendanceSite?.id, DELTA_PLAZA.id);
    assert.equal(initial.attendanceSource, "nearest_suggestion");
    assert.equal(initial.needsVisibleChoice, true);
    assert.equal(initial.workSite?.id, DELTA_PLAZA.id);
    assert.deepEqual(
      initial.attendanceSiteAssignments.map((a) => a.site_id),
      [DELTA_PLAZA.id],
    );
    assert.deepEqual(
      initial.selectedSiteAssignments.map((a) => a.site_id),
      [DELTA_PLAZA.id],
    );
    assert.deepEqual(
      initial.otherAssignments.map((a) => a.site_id),
      [ATLAS_TOWER.id],
    );
    assert.equal(resolveShortcutSiteId(initial.workSite?.id ?? null, sites), DELTA_PLAZA.id);

    // Step 2: Worker explicitly selects Atlas Tower.
    const explicitAtlas = createScopedSiteChoice(SCOPE_DAY1, ATLAS_TOWER.id);

    // Step 3: Subsequent GPS updates arrive (still right on top of Delta Plaza).
    const afterGpsUpdate1 = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites,
      todayAssign,
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat + 0.0001, lng: DELTA_PLAZA.lng - 0.0001 },
      manualChoice: explicitAtlas,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });

    const afterGpsUpdate2 = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites,
      todayAssign,
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: explicitAtlas,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });

    for (const ctx of [afterGpsUpdate1, afterGpsUpdate2]) {
      assert.equal(ctx.attendanceSite?.id, ATLAS_TOWER.id);
      assert.equal(ctx.attendanceSource, "manual");
      assert.equal(ctx.needsVisibleChoice, false);
      assert.equal(ctx.workSite?.id, ATLAS_TOWER.id);
      assert.equal(ctx.nearestSite?.id, DELTA_PLAZA.id);
      assert.deepEqual(
        ctx.attendanceSiteAssignments.map((a) => a.site_id),
        [ATLAS_TOWER.id],
      );
      assert.deepEqual(
        ctx.otherAssignments.map((a) => a.site_id),
        [DELTA_PLAZA.id],
      );
      assert.equal(resolveShortcutSiteId(ctx.workSite?.id ?? null, sites), ATLAS_TOWER.id);
    }
  });

  it("Option B: recorded active shift site is default check-out target; GPS and browsing another site never change it", () => {
    const sites = [ATLAS_TOWER, DELTA_PLAZA, HORIZON_HUB];
    const todayAssign = [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT];

    // Worker checked in at Atlas Tower, walks near Delta Plaza, and browses Delta Plaza in Tasks.
    const res = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites,
      todayAssign,
      isCheckedIn: true,
      openSiteId: ATLAS_TOWER.id,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: createScopedSiteChoice(SCOPE_DAY1, DELTA_PLAZA.id),
      checkoutOverride: null,
      browseChoice: createScopedSiteChoice(SCOPE_DAY1, DELTA_PLAZA.id),
      lockedAttendanceSiteId: null,
    });

    assert.equal(res.recordedShiftSite?.id, ATLAS_TOWER.id);
    assert.equal(res.attendanceSite?.id, ATLAS_TOWER.id);
    assert.equal(res.attendanceSource, "active_shift");
    assert.equal(res.isCrossSiteCheckout, false);
    // Attendance card assignment matches Atlas Tower; Workspace browsing shows Delta Plaza.
    assert.deepEqual(
      res.attendanceSiteAssignments.map((a) => a.site_id),
      [ATLAS_TOWER.id],
    );
    assert.equal(res.workSite?.id, DELTA_PLAZA.id);
    assert.deepEqual(
      res.selectedSiteAssignments.map((a) => a.site_id),
      [DELTA_PLAZA.id],
    );
  });

  it("Option B: explicit cross-site check-out action exposes both recorded shift site and chosen check-out site", () => {
    const sites = [ATLAS_TOWER, DELTA_PLAZA];
    const res = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites,
      todayAssign: [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT],
      isCheckedIn: true,
      openSiteId: ATLAS_TOWER.id,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: null,
      checkoutOverride: createScopedSiteChoice(SCOPE_DAY1, DELTA_PLAZA.id),
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });

    assert.equal(res.isCrossSiteCheckout, true);
    assert.equal(res.attendanceSource, "cross_site_checkout");
    assert.equal(res.recordedShiftSite?.name, "Atlas Tower");
    assert.equal(res.attendanceSite?.name, "Delta Plaza");
  });

  it("manual site choice is scoped strictly to current tenant, user, and day", () => {
    const storage = makeMemoryStorage();
    const saved = createScopedSiteChoice(SCOPE_DAY1, ATLAS_TOWER.id);
    writeScopedSiteChoice(storage, saved);

    // Same scope reads back cleanly.
    assert.deepEqual(readScopedSiteChoice(storage, SCOPE_DAY1), saved);
    assert.equal(matchesSiteScope(saved, SCOPE_DAY1), true);

    // Next day resets.
    const nextDay: SiteChoiceScope = { ...SCOPE_DAY1, day: "2026-12-26" };
    assert.equal(readScopedSiteChoice(storage, nextDay), null);

    // Different user resets.
    const otherUser: SiteChoiceScope = { ...SCOPE_DAY1, userId: "worker-2" };
    assert.equal(readScopedSiteChoice(storage, otherUser), null);

    // Different tenant resets.
    const otherTenant: SiteChoiceScope = { ...SCOPE_DAY1, tenantId: 2 };
    assert.equal(readScopedSiteChoice(storage, otherTenant), null);

    // Passing a stale-day choice into resolver is ignored in favor of nearest suggestion.
    const resolved = resolveWorkerSiteSelection({
      scope: nextDay,
      sites: [ATLAS_TOWER, DELTA_PLAZA],
      todayAssign: [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT],
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: saved,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });
    assert.equal(resolved.attendanceSite?.id, DELTA_PLAZA.id);
    assert.equal(resolved.attendanceSource, "nearest_suggestion");
  });

  it("GPS updates cannot switch target site while a submission or confirmation is in progress", () => {
    // Initially near Atlas Tower (no manual choice), user starts submission -> locked to Atlas Tower.
    const locked = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [ATLAS_TOWER, DELTA_PLAZA],
      todayAssign: [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT],
      isCheckedIn: false,
      openSiteId: null,
      // New GPS update suddenly reports closer to Delta Plaza mid-submission!
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: ATLAS_TOWER.id,
    });

    assert.equal(locked.attendanceSite?.id, ATLAS_TOWER.id);
    assert.equal(locked.nearestSite?.id, DELTA_PLAZA.id);
  });

  it("single assigned site is selected automatically without requiring visible disambiguation", () => {
    const res = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [ATLAS_TOWER],
      todayAssign: [ATLAS_ASSIGNMENT],
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });

    assert.equal(res.attendanceSite?.id, ATLAS_TOWER.id);
    assert.equal(res.attendanceSource, "single_assignment");
    assert.equal(res.needsVisibleChoice, false);
  });

  it("handles removed/unavailable manual site, unassigned workers, and zero available sites cleanly", () => {
    // Manual site removed from available sites -> clears stale choice & falls back safely.
    const removedManual = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [DELTA_PLAZA],
      todayAssign: [],
      isCheckedIn: false,
      openSiteId: null,
      pos: null,
      manualChoice: createScopedSiteChoice(SCOPE_DAY1, HORIZON_HUB.id),
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });
    assert.equal(removedManual.staleManualChoiceCleared, true);
    assert.equal(removedManual.attendanceSite?.id, DELTA_PLAZA.id);

    // Unassigned worker with multiple active sites -> suggests nearest visibly.
    const unassignedMulti = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [ATLAS_TOWER, DELTA_PLAZA],
      todayAssign: [],
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });
    assert.equal(unassignedMulti.attendanceSite?.id, DELTA_PLAZA.id);
    assert.equal(unassignedMulti.attendanceSource, "nearest_suggestion");
    assert.equal(unassignedMulti.needsVisibleChoice, true);
    assert.equal(resolveShortcutSiteId(unassignedMulti.workSite?.id ?? null, []), null);

    // Zero active sites -> null safely.
    const noSites = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [],
      todayAssign: [],
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: ATLAS_TOWER.lat, lng: ATLAS_TOWER.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      lockedAttendanceSiteId: null,
    });
    assert.equal(noSites.attendanceSite, null);
    assert.equal(noSites.attendanceSource, "none");
    assert.equal(noSites.workSite, null);
  });

  it("preserves confirmed cross-site check-out site after offline app reopen from pending IndexedDB attempt", () => {
    // App reopened offline: checkoutOverride is null in memory, GPS is back near Atlas Tower,
    // but IndexedDB still holds the confirmed cross-site check-out for Delta Plaza.
    const reopened = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [ATLAS_TOWER, DELTA_PLAZA],
      todayAssign: [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT],
      isCheckedIn: true,
      openSiteId: ATLAS_TOWER.id,
      pos: { lat: ATLAS_TOWER.lat, lng: ATLAS_TOWER.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      pendingAttempt: { type: "check_out", siteId: DELTA_PLAZA.id },
      lockedAttendanceSiteId: null,
    });

    assert.equal(reopened.recordedShiftSite?.id, ATLAS_TOWER.id);
    assert.equal(reopened.attendanceSite?.id, DELTA_PLAZA.id);
    assert.equal(reopened.attendanceSource, "cross_site_checkout");
    assert.equal(reopened.isCrossSiteCheckout, true);
  });

  it("preserves queued check-in site after offline app reopen even if GPS is nearer another site", () => {
    const reopened = resolveWorkerSiteSelection({
      scope: SCOPE_DAY1,
      sites: [ATLAS_TOWER, DELTA_PLAZA],
      todayAssign: [ATLAS_ASSIGNMENT, DELTA_ASSIGNMENT],
      isCheckedIn: false,
      openSiteId: null,
      pos: { lat: DELTA_PLAZA.lat, lng: DELTA_PLAZA.lng },
      manualChoice: null,
      checkoutOverride: null,
      browseChoice: null,
      pendingAttempt: { type: "check_in", siteId: ATLAS_TOWER.id },
      lockedAttendanceSiteId: null,
    });

    assert.equal(reopened.attendanceSite?.id, ATLAS_TOWER.id);
    assert.equal(reopened.needsVisibleChoice, false);
  });
});
