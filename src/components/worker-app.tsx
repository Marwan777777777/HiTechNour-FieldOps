import { Workspace } from "./operations";
import { compressImage } from "@/lib/compress-image";
import { Assignments, TaskHeader, type TaskPage } from "./worker/task-space";
import { Clock, Palmtree } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Empty, FlagChip, Kicker, Panel } from "@/components/chrome";
import { Skeleton } from "@/components/ui/skeleton";
import { cairoDate, haversineMeters, isInsideGeofence } from "@/lib/geo";
import { type Locale, t } from "@/lib/i18n";
import { useAttendanceQueue } from "@/lib/use-attendance-queue";
import {
  refreshHome,
  loadHistory,
  loadNotifications,
  loadReports,
  markNotificationsRead,
  submitReport,
  updateProfile,
  type HomeData,
} from "@/lib/server/field";
import type { AttendanceRequestRow } from "@/lib/server/types";
import { answerSurvey, loadSurveys } from "@/lib/server/comms";
import { myLeave, requestLeave } from "@/lib/server/leave";
import { HoursHeat } from "./hours-heat";
import { clientEventId } from "@/lib/utils";
import { getDeviceId, punchMessage, signDeviceProof } from "@/lib/device-bind";
import { evaluateGpsAdvisory } from "@/lib/geo-advisory";
import { GPS_CONFIG } from "@/lib/gps-acquisition";
import { useGpsAcquisition } from "@/lib/use-gps-acquisition";
import { planPunch } from "@/lib/punch-plan";
import { AttendanceCard } from "./worker/attendance-card";
import { MissedPunchSheet } from "./worker/missed-punch-sheet";
import { AttendanceRecoveryBanner, attendanceErrorCopy } from "./worker/attendance-recovery-banner";
import { TodaySecondarySections } from "./worker/today-secondary-sections";
import { WorkerGreeting } from "./worker/worker-header";
import { WorkerNav, type WorkerTab } from "./worker/worker-nav";
import { WorkerBoards, WorkerContractDesk, WorkerKnowledge } from "./platform-desk";
import { ManagerOperations } from "./worker/manager-operations";
import "./worker/worker-shell.css";
import { Sheet } from "@/components/ui/sheet";
import {
  createScopedSiteChoice,
  readScopedSiteChoice,
  resolveWorkerSiteSelection,
  writeScopedSiteChoice,
  type ResolvedWorkerSiteContext,
  type ScopedSiteChoice,
} from "@/lib/worker-site-selection";
import { resolveWorkerAttendanceState } from "@/lib/worker-attendance-state";

type Tab = WorkerTab;

function SurveyList({ locale, compact }: { locale: Locale; compact?: boolean }) {
  const q = useQuery({ queryKey: ["htn-surveys"], queryFn: () => loadSurveys() });
  const [draft, setDraft] = useState<Record<number, string>>({});
  const send = useMutation({
    mutationFn: (id: number) => answerSurvey({ data: { surveyId: id, answer: draft[id] ?? "" } }),
    onSuccess: () => {
      toast.success(t(locale, "saved"));
      void q.refetch();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const open = (q.data?.rows ?? []).filter((s) => !s.answered);
  if (q.isLoading) return compact ? null : <Skeleton className="h-24" />;
  if (!open.length) return compact ? null : <Empty>{t(locale, "noOpenSurveys")}</Empty>;
  return (
    <div className="grid gap-2">
      {open.map((s) => (
        <Panel key={s.id}>
          <Kicker>{t(locale, "surveys")}</Kicker>
          <p className="text-sm font-medium">{s.title}</p>
          <p className="mt-1 text-sm text-muted">{s.body}</p>
          <textarea
            className="mt-2 min-h-20 w-full rounded-lg border border-line bg-elevated px-3 py-2 text-sm"
            placeholder={t(locale, "surveyAnswer")}
            value={draft[s.id] ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, [s.id]: e.target.value }))}
          />
          <Button className="mt-2 w-full" disabled={send.isPending} onClick={() => send.mutate(s.id)}>
            {t(locale, "submitAnswer")}
          </Button>
        </Panel>
      ))}
    </div>
  );
}

type AttendanceQueue = ReturnType<typeof useAttendanceQueue>;

export function WorkerApp({
  home,
  locale,
  onHome,
  embedded = false,
}: {
  home: HomeData;
  locale: Locale;
  onHome: (next: HomeData) => void;
  embedded?: boolean;
}) {
  const queue = useAttendanceQueue(home, locale, onHome);
  const gps = useGpsAcquisition();
  const [tab, setTab] = useState<Tab>("home");
  const [taskPage, setTaskPage] = useState<TaskPage>("orders");
  const [managerOpen, setManagerOpen] = useState(false);
  function navigateTo(next: Tab) {
    if (next === "jobs") setTaskPage("orders");
    setTab(next);
    if (!embedded) window.scrollTo(0, 0);
  }

  const client = useQueryClient();
  // Queue recovery owns home while an event is unsettled. Discard late reads
  // across a punch, account switch, profile update or lock.
  useEffect(() => {
    if (queue.blocked) return;
    let disposed = false;
    let running = false;
    let lastRead = Date.now();
    const refresh = async () => {
      if (running || document.hidden || !navigator.onLine) return;
      running = true;
      try {
        const next = await refreshHome();
        if (disposed || next.me.user_id !== home.me.user_id || next.me.tenant_id !== home.me.tenant_id) return;
        lastRead = Date.now();
        onHome(next);
        for (const key of [["operations", home.me.user_id], ["htn-jobs"], ["htn-my-leave"]]) {
          void client.invalidateQueries({ queryKey: key });
        }
      } catch {
        // Keep the last authenticated view usable on a transient disconnect.
      } finally {
        running = false;
      }
    };
    const tick = () => {
      if (cairoDate() !== home.today || Date.now() - lastRead >= 300_000) void refresh();
    };
    const timer = window.setInterval(tick, 30_000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [home, queue.blocked, client, onHome]);

  const scope = useMemo(
    () => ({
      tenantId: home.me.tenant_id,
      userId: home.me.user_id,
      day: home.today,
    }),
    [home.me.tenant_id, home.me.user_id, home.today],
  );

  const [manualChoice, setManualChoice] = useState<ScopedSiteChoice | null>(() =>
    readScopedSiteChoice(
      typeof window !== "undefined" ? window.sessionStorage : null,
      scope,
    ),
  );
  const [checkoutOverride, setCheckoutOverride] = useState<ScopedSiteChoice | null>(null);
  const [browseChoice, setBrowseChoice] = useState<ScopedSiteChoice | null>(null);
  const [lockedAttendanceSiteId, setLockedAttendanceSiteId] = useState<number | null>(null);

  // Re-scope manual choice whenever user, tenant, or Cairo day changes.
  useEffect(() => {
    setManualChoice(
      readScopedSiteChoice(
        typeof window !== "undefined" ? window.sessionStorage : null,
        scope,
      ),
    );
    setCheckoutOverride(null);
    setBrowseChoice(null);
  }, [scope]);

  // Clear cross-site checkout override and browse override once a shift is closed.
  useEffect(() => {
    if (!home.isCheckedIn) {
      setCheckoutOverride(null);
      setBrowseChoice(null);
    }
  }, [home.isCheckedIn]);

  const pendingAttempt = useMemo(
    () =>
      queue.item
        ? {
            type: queue.item.attempt.payload.type,
            siteId: queue.item.attempt.payload.siteId,
          }
        : null,
    [queue.item],
  );

  const siteCtx = useMemo(
    () =>
      resolveWorkerSiteSelection({
        scope,
        sites: home.sites,
        todayAssign: home.todayAssign,
        isCheckedIn: home.isCheckedIn,
        openSiteId: home.openSiteId,
        pos: gps.reading,
        manualChoice,
        checkoutOverride,
        browseChoice,
        pendingAttempt,
        lockedAttendanceSiteId,
      }),
    [
      scope,
      home.sites,
      home.todayAssign,
      home.isCheckedIn,
      home.openSiteId,
      gps.reading,
      manualChoice,
      checkoutOverride,
      browseChoice,
      pendingAttempt,
      lockedAttendanceSiteId,
    ],
  );

  // Drop stale persisted choice if that site was removed or unassigned.
  useEffect(() => {
    if (!siteCtx.staleManualChoiceCleared) return;
    setManualChoice(null);
    writeScopedSiteChoice(typeof window !== "undefined" ? window.sessionStorage : null, null);
  }, [siteCtx.staleManualChoiceCleared]);

  const handleSelectManualSite = (nextSiteId: number) => {
    const choice = createScopedSiteChoice(scope, nextSiteId);
    setManualChoice(choice);
    setBrowseChoice(null);
    writeScopedSiteChoice(typeof window !== "undefined" ? window.sessionStorage : null, choice);
  };

  const handleSelectCheckoutSite = (nextSiteId: number | null) => {
    if (nextSiteId == null || nextSiteId === home.openSiteId) {
      setCheckoutOverride(null);
      return;
    }
    setCheckoutOverride(createScopedSiteChoice(scope, nextSiteId));
  };

  const handleWorkspaceSiteChange = (nextSiteId: number) => {
    if (home.isCheckedIn) {
      // Option B: browsing another site during an active shift must NEVER change check-out target.
      setBrowseChoice(createScopedSiteChoice(scope, nextSiteId));
      return;
    }
    handleSelectManualSite(nextSiteId);
  };

  const ownerKey = `${home.me.tenant_id}:${home.me.user_id}`;
  const todaySiteId = siteCtx.attendanceSite?.id ?? siteCtx.workSite?.id ?? null;
  const todaySiteName = siteCtx.attendanceSite?.name ?? siteCtx.workSite?.name ?? null;
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      setKeyboardInset(inset > 110 ? inset : 0);
      const field = document.activeElement;
      if (inset > 110 && field instanceof HTMLElement) {
        field.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    window.addEventListener("focusin", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      window.removeEventListener("focusin", sync);
    };
  }, []);

  return (
    <div
      className={`${embedded ? "worker-shell rounded-2xl border border-line p-3" : ""} mx-auto flex max-w-lg flex-col ${embedded ? "" : "min-h-[calc(100dvh-3.5rem)]"}`}
      lang={embedded ? locale : undefined}
      data-keyboard={keyboardInset > 0 ? "open" : "closed"}
    >
      {embedded ? <WorkerNav tab={tab} locale={locale} embedded onSelect={navigateTo} /> : null}
      <main
        className={`min-w-0 flex-1 px-3.5 pt-3 sm:px-4 ${embedded ? "pb-2" : "pb-24"}`}
        style={keyboardInset > 0 ? { paddingBottom: keyboardInset + 24 } : undefined}
      >
        {tab !== "home" ? (
          <AttendanceRecoveryBanner
            queue={queue}
            locale={locale}
            sites={home.sites}
            recordedShiftSiteName={siteCtx.recordedShiftSite?.name ?? null}
          />
        ) : null}
        {tab === "home" ? (
          <>
            <WorkerGreeting
              onOperations={home.me.role === "manager" ? () => setManagerOpen(true) : undefined}
              locale={locale}
              fullName={home.me.full_name}
              today={home.today}
            />
            <HomeTab
              home={home}
              locale={locale}
              queue={queue}
              gps={gps}
              siteCtx={siteCtx}
              onSelectManualSite={handleSelectManualSite}
              onSelectCheckoutSite={handleSelectCheckoutSite}
              onLockAttendanceSite={setLockedAttendanceSiteId}
            />
          </>
        ) : null}
        {tab === "jobs" && <>
          <TaskHeader page={taskPage} choose={setTaskPage} locale={locale} leave={<LeavePanel locale={locale} />} />
          {taskPage === "assignments" && <Assignments locale={locale}
            allowed={home.sites.map((s) => s.id)}
            select={(id) => {
              handleWorkspaceSiteChange(id);
              navigateTo("jobs");
            }} />}
        </>}
        <div hidden={tab === "me" || (tab === "jobs" && taskPage === "assignments")}>
          <Workspace
            key={ownerKey}
            locale={locale}
            owner={home.me.user_id}
            mobile
            initial={(tab === "home" ? todaySiteId : siteCtx.workSite?.id) ?? 0}
            selectedSiteId={tab === "home" ? todaySiteId : (siteCtx.workSite?.id ?? null)}
            onSelectSite={handleWorkspaceSiteChange}
            hideTodaySiteSelect
            todayAssignments={tab === "home" ? siteCtx.attendanceSiteAssignments : siteCtx.selectedSiteAssignments}
            workSiteName={tab === "home" ? todaySiteName : (siteCtx.workSite?.name ?? null)}
            today={tab === "home"}
            view={tab === "jobs" ? taskPage === "overview" ? "overview" : "orders" : tab === "me" ? "orders" : tab}
            jump={(k) => navigateTo(k as Tab)}
          />
        </div>
        {tab === "home" ? (
          <>
            {home.me.role === "manager" && (
              <ManagerOperations
                open={managerOpen}
                onOpenChange={setManagerOpen}
                locale={locale}
                today={home.today}
                userId={home.me.user_id}
              />
            )}
            <TodaySecondarySections
              home={home}
              locale={locale}
              siteCtx={siteCtx}
              onSelectManualSite={handleSelectManualSite}
            />
          </>
        ) : null}
        <div hidden={tab !== "reports"}>
          <details>
            <summary className="ops-link min-h-12 w-full text-accent">{locale==="ar"?"تقارير ميدانية أخرى":"Other field reports"}</summary>
            <ReportsTab
              key={ownerKey}
              home={home}
              locale={locale}
              selectedSiteId={siteCtx.workSite?.id ?? null}
              active={tab === "reports"}
            />
          </details>
        </div>
        {tab==="me"&&<><MeTab home={home} locale={locale} onHome={onHome}/><WorkerBoards locale={locale}/><WorkerContractDesk locale={locale}/><WorkerKnowledge locale={locale}/><details><summary className="ops-link"><Clock size={16}/>{t(locale,"history")}</summary><HistoryTab locale={locale} home={home} queue={queue}/></details></>}
      </main>
      {embedded ? null : <WorkerNav tab={tab} locale={locale} onSelect={navigateTo} />}
    </div>
  );
}

type GpsAcquisition = ReturnType<typeof useGpsAcquisition>;

function HomeTab({
  home,
  locale,
  queue,
  gps,
  siteCtx,
  onSelectManualSite,
  onSelectCheckoutSite,
  onLockAttendanceSite,
}: {
  home: HomeData;
  locale: Locale;
  queue: AttendanceQueue;
  gps: GpsAcquisition;
  siteCtx: ResolvedWorkerSiteContext;
  onSelectManualSite: (siteId: number) => void;
  onSelectCheckoutSite: (siteId: number | null) => void;
  onLockAttendanceSite: (siteId: number | null) => void;
}) {
  const pos = gps.reading;
  // Re-evaluate the age label even when a stationary phone stops emitting fixes.
  const [, refreshAge] = useState(0);
  useEffect(() => {
    if (!pos) return;
    const remaining = Date.parse(pos.gpsFixAt) + GPS_CONFIG.bestStaleMs - Date.now();
    if (!Number.isFinite(remaining) || remaining < 0) return;
    const timer = window.setTimeout(() => refreshAge((n) => n + 1), remaining + 10);
    return () => window.clearTimeout(timer);
  }, [pos]);
  const requestLocation = gps.start;
  const didAutoExpand = useRef(false);

  // Picker, review, and cross-site checkout confirmation modals
  const [sitePickerOpen, setSitePickerOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [missedPunchOpen, setMissedPunchOpen] = useState(false);
  const [reviewReason, setReviewReason] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [crossSiteConfirmAction, setCrossSiteConfirmAction] = useState<"punch" | "pending_review" | null>(null);

  const { sitesByDistance, attendanceSite: site, recordedShiftSite, isCrossSiteCheckout } = siteCtx;

  // Group the distance-sorted list by site_groups. Grouping preserves the
  // order sites were pushed in, so within each group the sites stay sorted
  // by distance for free - no separate per-group sort needed. Groups
  // themselves come out ordered by whichever group contains the closest
  // site overall, since that's the group whose first site appears earliest
  // in sitesByDistance.
  const groupedSites = useMemo(() => {
    const map = new Map<string, typeof sitesByDistance>();
    for (const s of sitesByDistance) {
      const key = s.group_name ?? t(locale, "ungroupedSites");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    }
    return [...map.entries()];
  }, [sitesByDistance, locale]);

  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  useEffect(() => {
    // Auto-expand the group with the overall-closest site, but only once
    // ever - a ref flag instead of checking openGroups.size, since size
    // legitimately goes back to 0 whenever the user collapses their last
    // open group, and re-checking size would silently reopen it right
    // after they closed it.
    if (groupedSites.length && !didAutoExpand.current) {
      didAutoExpand.current = true;
      setOpenGroups(new Set([groupedSites[0][0]]));
    }
  }, [groupedSites]);

  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const dist = pos && site ? haversineMeters(pos.lat, pos.lng, site.lat, site.lng) : null;

  // Evaluate advisory GPS state using Phase 1B.0.6 rules
  const gpsAdvisory = evaluateGpsAdvisory(
    dist,
    site?.radius_meters ?? 50,
    pos?.accuracy
  );

  const plan = planPunch({
    isCheckedIn: home.isCheckedIn,
    pending: home.pendingRequests ?? [],
    state: gpsAdvisory.state,
    canPunch: gpsAdvisory.canPunch,
    maxAccuracyMeters: site?.max_gps_accuracy_m,
    distance: dist,
    radius: site?.radius_meters ?? 50,
    accuracy: pos?.accuracy ?? null,
    mock: pos?.mock,
  });

  const punch = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async () => {
      if (!site || !pos) throw new Error(t(locale, "waitingLocation"));
      const here = isInsideGeofence(
        haversineMeters(pos.lat, pos.lng, site.lat, site.lng),
        site.radius_meters,
        pos.accuracy,
      );
      // A poor-accuracy check-out may sit outside the capped buffer; the plan
      // already required its accuracy circle to touch the site.
      if (plan.mode !== "direct" || (!here && dist != null && dist - pos.accuracy > site.radius_meters)) throw new Error(t(locale, "mustBeInside"));
      const eventId = clientEventId();
      const deviceId = await getDeviceId();
      const proof = await signDeviceProof(
        punchMessage({
          deviceId,
          clientEventId: eventId,
          type: home.isCheckedIn ? "check_out" : "check_in",
          lat: pos.lat,
          lng: pos.lng,
          siteId: site.id,
        }),
      );
      const payload = {
        siteId: site.id,
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy,
        altitude: pos.altitude,
        speed: pos.speed,
        mock: pos.mock,
        gpsFixAt: pos.gpsFixAt,
        deviceId: proof.deviceId,
        devicePublicKey: proof.devicePublicKey,
        deviceSignature: proof.deviceSignature,
        webauthnId: proof.webauthnId,
        type: (home.isCheckedIn ? "check_out" : "check_in") as "check_in" | "check_out",
        clientEventId: eventId,
      };
      await queue.save({kind:"punch",payload});
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : t(locale,"attendanceNotSaved")),
  });

  // Lock target site whenever a submission, confirmation, or modal is in progress
  // so arriving GPS updates cannot switch the target site underneath the worker.
  const interactionLocked =
    punch.isPending ||
    submittingReview ||
    reviewOpen ||
    sitePickerOpen ||
    crossSiteConfirmAction !== null ||
    Boolean(queue.item);

  useEffect(() => {
    if (interactionLocked && site) {
      onLockAttendanceSite(site.id);
    } else if (!interactionLocked) {
      onLockAttendanceSite(null);
    }
  }, [interactionLocked, site, onLockAttendanceSite]);

  useEffect(() => () => onLockAttendanceSite(null), [onLockAttendanceSite]);

  const deviceApproved = home.me.device_approved;

  const attendanceState = resolveWorkerAttendanceState({
    isCheckedIn: home.isCheckedIn,
    openSiteId: home.openSiteId,
    todayHours: home.todayHours ?? 0,
    timeline: home.timeline,
    pendingRequests: home.pendingRequests ?? [],
    deviceApproved,
    sitesCount: home.sites.length,
    assignedSitesCount: home.todayAssign.length,
    attendanceSite: site,
    recordedShiftSite,
    isCrossSiteCheckout,
    needsVisibleChoice: siteCtx.needsVisibleChoice,
    gpsPhase: gps.phase,
    permState: gps.permState,
    pos,
    distanceMeters: dist,
    gpsAdvisory,
    plan,
    queue: {
      item: queue.item,
      busy: queue.busy,
      storageError: queue.storageError,
      refreshFailed: queue.refreshFailed,
      legacy: queue.legacy,
      blocked: queue.blocked,
      isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
    },
  });

  const effectiveGpsState = attendanceState.gps.effectiveAdvisoryState;
  const rejectionReasonText =
    attendanceState.sync.state === "rejected" && attendanceState.sync.rejectionCode
      ? attendanceErrorCopy(locale, attendanceState.sync.rejectionCode)
      : null;

  const handlePrimaryAction = () => {
    const kind = attendanceState.primaryAction.kind;
    if (kind === "enable_location" || kind === "recheck_permission" || kind === "retry_gps") {
      requestLocation();
      return;
    }
    if (kind === "retry_sync") {
      queue.retry();
      return;
    }
    if (kind === "dismiss_rejection") {
      void queue.dismiss();
      return;
    }
    if (kind === "request_review") {
      if (site) onLockAttendanceSite(site.id);
      setReviewOpen(true);
      return;
    }
    if (kind === "punch_check_in" || kind === "punch_check_out" || kind === "send_for_approval") {
      if (site) onLockAttendanceSite(site.id);
      if (isCrossSiteCheckout && recordedShiftSite && site) {
        setCrossSiteConfirmAction(plan.mode === "pending" ? "pending_review" : "punch");
        return;
      }
      if (plan.mode === "pending" && pos) {
        void handleReviewSubmit(`Auto: GPS accuracy ±${Math.round(pos.accuracy)}m`);
      } else {
        punch.mutate();
      }
    }
  };

  const handleReviewSubmit = async (autoReason?: string) => {
    if (!site || queue.blocked || submittingReview || punch.isPending) return;
    const reason = autoReason ?? reviewReason.trim();
    if (reason.length < 5) {
      toast.error(t(locale, "reviewReasonRequired"));
      return;
    }
    setSubmittingReview(true);
    try {
      const eventId = clientEventId();
      const deviceId = await getDeviceId();
      const proof = await signDeviceProof(`review:${deviceId}:${eventId}:${site.id}`);
      await queue.save({
        kind:"review", payload: {
          siteId: site.id,
          type: plan.type,
          lat: pos?.lat ?? null,
          lng: pos?.lng ?? null,
          accuracy: pos?.accuracy ?? null,
          distanceMeters: dist != null ? Math.round(dist) : null,
          advisoryState: effectiveGpsState,
          reason,
          deviceId: proof.deviceId,
          deviceSignature: proof.deviceSignature,
          devicePublicKey: proof.devicePublicKey,
          clientEventId: eventId,
          gpsFixAt: pos?.gpsFixAt ?? null,
        },
      });
      setReviewReason("");
      setReviewOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t(locale,"attendanceNotSaved"));
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="grid min-w-0 gap-3">
      {/* Cohesive state-driven attendance card (site, picker, map, active-shift hero / geofence preview, status & single primary action) */}
      <AttendanceCard
        locale={locale}
        siteCtx={siteCtx}
        attendanceState={attendanceState}
        queue={queue}
        sites={home.sites}
        pos={pos}
        distanceMeters={dist}
        isCheckedIn={home.isCheckedIn}
        sitesCount={home.sites.length}
        checkingPermission={gps.checkingPermission}
        isSubmitting={punch.isPending || submittingReview}
        deviceId={home.me.device_id ?? home.me.pending_device_id}
        rejectionReasonText={rejectionReasonText}
        onOpenSitePicker={() => setSitePickerOpen(true)}
        onReturnToShiftSite={() => onSelectCheckoutSite(null)}
        onPrimaryAction={handlePrimaryAction}
        onRetryGps={requestLocation}
        onRequestReview={() => {
          if (site) onLockAttendanceSite(site.id);
          setReviewOpen(true);
        }}
        onRequestMissedPunch={() => setMissedPunchOpen(true)}
      />

      {/* Pending Attendance Review Requests Banner */}
      {home.pendingRequests && home.pendingRequests.length > 0 ? (
        <div className="grid gap-2">
          {home.pendingRequests.map((req: AttendanceRequestRow) => (
            <div
              key={req.id}
              className="rounded-xl border-s-4 border-warn bg-[var(--wk-warn-soft)] p-3 text-xs text-fg"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-warn">
                  {req.request_kind === "missed_punch" ? t(locale, "missedPunchKind") : t(locale, "attendanceRequests")} · {req.type === "check_in" ? t(locale, "checkIn") : t(locale, "checkOut")}
                </span>
                <span className="wk-num rounded-full bg-surface/70 px-2 py-0.5 text-[10px] font-medium text-warn">
                  {t(locale, "pendingReview")}
                </span>
              </div>
              <div className="mt-1 text-muted">
                <span>{req.site_name}</span>
                {req.request_kind === "missed_punch" ? (
                  <>
                    {" · "}
                    {t(locale, "requestedTime")}:{" "}
                    <span dir="ltr" className="wk-num">
                      {new Date(req.attempted_at).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { timeZone: "Africa/Cairo" })}
                    </span>
                    {" · "}
                    {t(locale, "recordedTime")}:{" "}
                    <span dir="ltr" className="wk-num">
                      {new Date(req.created_at).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { timeZone: "Africa/Cairo" })}
                    </span>
                  </>
                ) : (
                  <>
                    {" · "}
                    <span dir="ltr" className="wk-num">
                      {new Date(req.attempted_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </>
                )}
              </div>
              <p className="mt-1 rounded bg-surface/60 p-1.5 text-muted italic">"{req.reason}"</p>
            </div>
          ))}
        </div>
      ) : null}

      <Sheet
        open={sitePickerOpen}
        onOpenChange={setSitePickerOpen}
        title={home.isCheckedIn ? t(locale, "checkoutOtherSiteBtn") : t(locale, "selectSite")}
      >
        <div className="grid gap-2">
          {home.isCheckedIn && recordedShiftSite ? (
            <div className="rounded-xl border border-line bg-elevated/70 p-3 text-xs text-muted">
              <p>
                {t(locale, "checkedInAtLabel")}: <strong className="text-fg">{recordedShiftSite.name}</strong>
              </p>
              {isCrossSiteCheckout ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2 h-8 text-xs"
                  onClick={() => {
                    onSelectCheckoutSite(null);
                    setSitePickerOpen(false);
                  }}
                >
                  {t(locale, "returnToShiftSiteBtn")}: {recordedShiftSite.name}
                </Button>
              ) : null}
            </div>
          ) : null}
          {groupedSites.map(([groupName, groupSites]) => {
            const isOpen = openGroups.has(groupName);
            return (
              <div key={groupName} className="overflow-hidden rounded-xl border border-line bg-elevated">
                <button
                  type="button"
                  onClick={() => toggleGroup(groupName)}
                  className="flex min-h-11 w-full items-center justify-between px-3 text-sm font-medium"
                  aria-expanded={isOpen}
                >
                  <span>
                    {groupName} · {groupSites.length}
                  </span>
                  <span className="text-xs text-muted">
                    {isOpen ? t(locale, "collapseGroup") : t(locale, "expandGroup")}
                  </span>
                </button>
                {isOpen ? (
                  <div className="border-t border-line">
                    {groupSites.map((s) => {
                      const meters = pos ? Math.round(haversineMeters(pos.lat, pos.lng, s.lat, s.lng)) : null;
                      const isGlobalClosest = pos && sitesByDistance[0]?.id === s.id;
                      const selected = site?.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            if (home.isCheckedIn) {
                              onSelectCheckoutSite(s.id);
                            } else {
                              onSelectManualSite(s.id);
                            }
                            setSitePickerOpen(false);
                          }}
                          className={`flex min-h-11 w-full items-center justify-between gap-3 border-t border-line/60 px-3 text-start text-sm first:border-t-0 ${
                            selected ? "bg-line/40 font-semibold text-fg" : "text-muted"
                          }`}
                        >
                          <span className="truncate">{s.name}</span>
                          <span className="shrink-0 font-mono text-xs">
                            {meters != null ? (meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`) : "—"}
                            {isGlobalClosest ? ` · ${t(locale, "closest")}` : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </Sheet>

      <Sheet
        open={crossSiteConfirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setCrossSiteConfirmAction(null);
        }}
        title={t(locale, "crossSiteCheckoutTitle")}
      >
        <div className="grid gap-3 text-xs">
          <p className="leading-relaxed text-muted">{t(locale, "crossSiteCheckoutBody")}</p>
          <div className="space-y-2 rounded-xl border border-line bg-elevated p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">{t(locale, "checkedInAtLabel")}</span>
              <strong className="text-fg">{recordedShiftSite?.name ?? "—"}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">{t(locale, "checkingOutAtLabel")}</span>
              <strong className="text-fg">{site?.name ?? "—"}</strong>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1 text-xs"
              onClick={() => setCrossSiteConfirmAction(null)}
            >
              {t(locale, "cancel")}
            </Button>
            <Button
              type="button"
              className="flex-1 text-xs"
              disabled={punch.isPending || submittingReview || queue.blocked || !pos || !site ||
                attendanceState.primaryAction.disabled ||
                (crossSiteConfirmAction === "punch"
                  ? attendanceState.primaryAction.kind !== "punch_check_out"
                  : attendanceState.primaryAction.kind !== "send_for_approval")}
              onClick={() => {
                const action = crossSiteConfirmAction;
                setCrossSiteConfirmAction(null);
                if (action === "pending_review" && pos) {
                  void handleReviewSubmit(`Auto: GPS accuracy ±${Math.round(pos.accuracy)}m`);
                } else {
                  punch.mutate();
                }
              }}
            >
              {t(locale, "confirmCrossSiteCheckout")}
            </Button>
          </div>
        </div>
      </Sheet>

      {/* Attendance Review Request Sheet */}
      <Sheet
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        title={t(locale, "requestAttendanceReview")}
      >
        <div className="grid gap-3 text-xs">
          <p className="text-muted leading-relaxed">
            {t(locale, "requestAttendanceReviewDesc")}
          </p>

          <div className="rounded-xl border border-line bg-elevated p-3 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-muted">{t(locale, "eventType")}</span>
              <span className="font-medium text-fg">
                {plan.type === "check_out" ? t(locale, "checkOut") : t(locale, "checkIn")}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">
                {isCrossSiteCheckout ? t(locale, "checkingOutAtLabel") : t(locale, "site")}
              </span>
              <span className="font-medium text-fg">{site?.name ?? "—"}</span>
            </div>
            {isCrossSiteCheckout && recordedShiftSite ? (
              <div className="flex justify-between">
                <span className="text-muted">{t(locale, "checkedInAtLabel")}</span>
                <span className="font-medium text-fg">{recordedShiftSite.name}</span>
              </div>
            ) : null}
            <div className="flex justify-between">
              <span className="text-muted">{t(locale, "currentGpsAccuracy")}</span>
              <span className="font-mono text-fg">{pos?.accuracy ? `${Math.round(pos.accuracy)}m` : "—"}</span>
            </div>
          </div>

          <div className="grid gap-1">
            <label htmlFor="review-reason" className="font-medium text-fg">
              {t(locale, "reasonForRequest")}
            </label>
            <textarea
              id="review-reason"
              rows={3}
              className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-fg placeholder:text-muted/60 focus:border-primary focus:outline-none"
              placeholder={t(locale, "reviewReasonPlaceholder")}
              value={reviewReason}
              onChange={(e) => setReviewReason(e.target.value)}
            />
          </div>

          <div className="mt-2 flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1 text-xs"
              onClick={() => setReviewOpen(false)}
              disabled={submittingReview}
            >
              {t(locale, "cancel")}
            </Button>
            <Button
              type="button"
              className="flex-1 text-xs"
              onClick={() => void handleReviewSubmit()}
              disabled={queue.blocked || submittingReview || reviewReason.trim().length < 5}
            >
              {submittingReview ? t(locale, "submitting") : t(locale, "submitReviewRequest")}
            </Button>
          </div>
        </div>
      </Sheet>
      <MissedPunchSheet
        key={`${site?.id ?? "none"}:${home.isCheckedIn}`}
        open={missedPunchOpen}
        onOpenChange={setMissedPunchOpen}
        locale={locale}
        home={home}
        queue={queue}
        defaultSiteId={site?.id ?? recordedShiftSite?.id ?? null}
        defaultType={home.isCheckedIn ? "check_out" : "check_in"}
      />
    </div>
  );
}

function HistoryTab({
  locale,
  home,
  queue,
}: {
  locale: Locale;
  home: HomeData;
  queue: AttendanceQueue;
}) {
  const [missedPunchOpen, setMissedPunchOpen] = useState(false);
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["htn-history", page],
    queryFn: () => loadHistory({ data: { page } }),
  });
  const missedPunchControls = (
    <>
      <button
        type="button"
        onClick={() => setMissedPunchOpen(true)}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-elevated px-3 text-sm font-semibold text-fg"
      >
        {t(locale, "forgotPunch")}
      </button>
      <MissedPunchSheet
        open={missedPunchOpen}
        onOpenChange={setMissedPunchOpen}
        locale={locale}
        home={home}
        queue={queue}
        defaultType={home.isCheckedIn ? "check_out" : "check_in"}
      />
    </>
  );
  if (q.isLoading) {
    return (
      <div className="grid gap-4">
        {missedPunchControls}
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (!q.data) {
    return (
      <div className="grid gap-4">
        {missedPunchControls}
        <Empty>{t(locale, "loadError")}</Empty>
      </div>
    );
  }
  const { monthly, hours, rows, total, pageSize } = q.data;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="grid gap-4">
      {missedPunchControls}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-line bg-surface px-3 py-3">
          <p className="text-xs uppercase tracking-widest text-muted">{t(locale, "daysPresent")}</p>
          <p className="mt-1 font-mono text-xl">
            {monthly.daysPresent}/{monthly.daysInMonth}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface px-3 py-3">
          <p className="text-xs uppercase tracking-widest text-muted">{t(locale, "monthlyHours")}</p>
          <p className="mt-1 font-mono text-xl">{hours.totalHours}h</p>
        </div>
      </div>
      <Panel>
        <Kicker>{t(locale, "hoursHeat")}</Kicker>
        <HoursHeat days={hours.days} />
      </Panel>
      <p className="text-xs text-faint">{t(locale, "flaggedExplain")}</p>
      {rows.length === 0 ? (
        <Empty>{t(locale, "emptyTimeline")}</Empty>
      ) : (
        <ul className="grid gap-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-line bg-surface px-3 py-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-medium">
                    {row.type === "check_in" ? t(locale, "checkIn") : t(locale, "checkOut")} · {row.site_name}
                  </p>
                  {row.is_manual ? (
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                      {t(locale, "manualAttendance")}
                    </span>
                  ) : null}
                  {row.is_reversed ? (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                      {t(locale, "reversed")}
                    </span>
                  ) : null}
                </div>
                <FlagChip reason={row.flag_reason} />
              </div>
              <p className="mt-1 font-mono text-xs text-faint">
                {new Date(row.actual_time ?? row.created_at).toLocaleString()} · {Math.round(row.distance_meters)} m · {row.status}
              </p>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 ? (
        <div className="flex justify-between">
          <Button variant="ghost" disabled={page <= 0} onClick={() => setPage((p) => p - 1)}>
            {t(locale, "prev")}
          </Button>
          <span className="font-mono text-xs text-faint">
            {page + 1}/{pages}
          </span>
          <Button variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            {t(locale, "next")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function LeavePanel({ locale }: { locale: Locale }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const [kind, setKind] = useState("annual");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [reason, setReason] = useState("");
  const ar = locale === "ar";
  const leaveLabels: Record<string, string> = {
    annual: t(locale, "annual"), sick: t(locale, "sick"),
    day_off: t(locale, "dayOff"), emergency: t(locale, "emergency"),
    pending: ar ? "قيد المراجعة" : "Pending",
    approved: ar ? "مقبول" : "Approved",
    rejected: ar ? "مرفوض" : "Rejected",
    cancelled: ar ? "ملغى" : "Cancelled",
  };
  const q = useQuery({ queryKey: ["htn-my-leave"], queryFn: () => myLeave() });
  const send = useMutation({
    mutationFn: () => requestLeave({ data: { kind, startDate: start, endDate: end, reason } }),
    onSuccess: () => {
      toast.success(t(locale, "leaveSubmitted"));
      setReason("");
      void q.refetch();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <div className="py-3">
      {q.data?.onLeave ? (
        <p className="mb-3 rounded-lg bg-warn/15 px-3 py-2 text-sm text-warn">{t(locale, "onLeaveToday")}</p>
      ) : null}
      <div className="grid gap-2">
        <select
          className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
          aria-label={t(locale,"leave")} value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="annual">{t(locale, "annual")}</option>
          <option value="sick">{t(locale, "sick")}</option>
          <option value="day_off">{t(locale, "dayOff")}</option>
          <option value="emergency">{t(locale, "emergency")}</option>
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" aria-label={locale==="ar"?"من تاريخ":"Start date"} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" aria-label={locale==="ar"?"إلى تاريخ":"End date"} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <input
          className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
          aria-label={t(locale, "leaveReason")}
          placeholder={t(locale, "leaveReason")}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button disabled={send.isPending} onClick={() => send.mutate()}>
          <Palmtree className="size-4" />
          {t(locale, "requestLeave")}
        </Button>
      </div>
      <ul className="mt-3 grid gap-1.5">
        {(q.data?.rows ?? []).slice(0, 6).map((row) => (
          <li key={row.id} className="flex items-center justify-between font-mono text-xs text-muted">
            <span>
              {leaveLabels[row.kind] ?? row.kind} · <bdi dir="ltr">{row.start_date} – {row.end_date}</bdi>
            </span>
            <span className="text-muted">{leaveLabels[row.status] ?? row.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReportsTab({
  home,
  locale,
  selectedSiteId,
  active,
}: {
  home: HomeData;
  locale: Locale;
  selectedSiteId: number | null;
  active: boolean;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<"report" | "site_issue">("report");
  const [category, setCategory] = useState("camera");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [photo, setPhoto] = useState<string | null>(null);
  const [draftSiteId, setDraftSiteId] = useState<number | undefined>(
    selectedSiteId ?? home.sites[0]?.id,
  );
  const hasDraft = Boolean(title.trim() || body.trim() || photo);

  // Follow selectedSiteId while the form is empty; once typing starts, lock the draft's target site.
  useEffect(() => {
    if (hasDraft) return;
    setDraftSiteId(selectedSiteId ?? home.sites[0]?.id);
  }, [hasDraft, selectedSiteId, home.sites]);

  const targetSite = home.sites.find((s) => s.id === draftSiteId);
  const needsSite = hasDraft && draftSiteId != null && !targetSite;
  const q = useQuery({ queryKey: ["htn-reports"], queryFn: () => loadReports(), enabled: active });
  const submit = useMutation({
    mutationFn: () => {
      if (needsSite) throw new Error(t(locale, "draftSiteChanged"));
      return submitReport({
        data: {
          title,
          body,
          siteId: targetSite?.id,
          kind,
          category: kind === "site_issue" ? category : null,
          priority,
          photoData: photo,
        },
      });
    },
    onSuccess: () => {
      toast.success(t(locale, "reportSubmitted"));
      setTitle("");
      setBody("");
      setPhoto(null);
      setDraftSiteId(selectedSiteId ?? home.sites[0]?.id);
      void q.refetch();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <div className="grid gap-4">
      <SurveyList locale={locale} />
      <Panel>
        <Kicker>{t(locale, "reports")}</Kicker>
        {needsSite && (
          <label className="mb-3 grid gap-2 text-sm text-warn">
            {t(locale, "draftSiteChanged")}
            <select className="min-h-11 rounded-lg bg-elevated px-3 text-fg" value=""
              onChange={(e) => setDraftSiteId(Number(e.target.value))}>
              <option value="" disabled>{t(locale, "selectSite")}</option>
              {home.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        {targetSite ? (
          <div className="mb-2 flex items-center justify-between rounded-lg border border-line bg-elevated px-3 py-2 text-xs">
            <span className="text-muted">{t(locale, "site")}</span>
            <strong className="text-fg">{targetSite.name}</strong>
          </div>
        ) : null}
        <div className="mb-2 grid grid-cols-2 gap-2">
          <select
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
            aria-label={t(locale, "fieldReport")}
            value={kind}
            onChange={(e) => setKind(e.target.value as "report" | "site_issue")}
          >
            <option value="report">{t(locale, "fieldReport")}</option>
            <option value="site_issue">{t(locale, "siteIssue")}</option>
          </select>
          <select
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
            value={priority}
            onChange={(e) => setPriority(e.target.value as "low" | "normal" | "high" | "urgent")}
          >
            <option value="low">{t(locale, "low")}</option>
            <option value="normal">{t(locale, "normal")}</option>
            <option value="high">{t(locale, "high")}</option>
            <option value="urgent">{t(locale, "urgent")}</option>
          </select>
        </div>
        {kind === "site_issue" ? (
          <select
            className="mb-2 h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="camera">{t(locale, "camera")}</option>
            <option value="access">{t(locale, "accessControl")}</option>
            <option value="fire">{t(locale, "fireAlarm")}</option>
            <option value="network">{t(locale, "networking")}</option>
            <option value="other">{t(locale, "other")}</option>
          </select>
        ) : null}
        <input
          className="h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm"
          aria-label={t(locale, "reportTitle")}
          placeholder={t(locale, "reportTitle")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="mt-2 min-h-28 w-full rounded-lg border border-line bg-elevated px-3 py-2 text-sm"
          aria-label={t(locale, "reportBody")}
          placeholder={t(locale, "reportBody")}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <label className="mt-2 block text-xs text-muted">
          {t(locale, "photo")}
          <input
            className="mt-1 block w-full text-sm"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) {
                setPhoto(null);
                return;
              }
              void compressImage(file).then(setPhoto).catch(() => setPhoto(null));
            }}
          />
        </label>
        {photo ? <img src={photo} alt="" className="mt-2 max-h-32 rounded-lg object-cover" /> : null}
        <Button className="mt-3 w-full" disabled={needsSite || submit.isPending} onClick={() => submit.mutate()}>
          {t(locale, "submitReport")}
        </Button>
      </Panel>
      {q.data?.rows.length ? (
        <ul className="grid gap-2">
          {q.data.rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-line bg-surface p-3">
              <p className="text-sm font-medium">{row.title}</p>
              <p className="mt-1 text-sm text-muted">{row.body}</p>
              <p className="mt-2 font-mono text-xs text-faint">
                {row.kind} · {row.priority} · {row.status} · {row.site_name ?? "—"}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{t(locale, "noReports")}</Empty>
      )}
    </div>
  );
}

function MeTab({
  home,
  locale,
  onHome,
}: {
  home: HomeData;
  locale: Locale;
  onHome: (next: HomeData) => void;
}) {
  const [name, setName] = useState(home.me.full_name);
  const [phone, setPhone] = useState(home.me.phone ?? "");
  const notes = useQuery({ queryKey: ["htn-notes"], queryFn: () => loadNotifications() });
  const save = useMutation({
    mutationFn: () => updateProfile({ data: { fullName: name, phone, locale } }),
    onSuccess: (next) => {
      onHome(next);
      toast.success(t(locale, "saved"));
    },
  });
  const readAll = useMutation({
    mutationFn: () => markNotificationsRead(),
    onSuccess: () => void notes.refetch(),
  });
  return (
    <div className="grid gap-4">
      <Panel>
        <Kicker>{t(locale, "profile")}</Kicker>
        <label className="block text-xs text-muted">
          {t(locale, "fullName")}
          <input
            className="mt-1 h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm text-fg"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="mt-3 block text-xs text-muted">
          {t(locale, "phone")}
          <input
            className="mt-1 h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm text-fg"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <p className="mt-3 font-mono text-xs text-faint">{t(locale, "bioOnPhone")}</p>
        <Button className="mt-3 w-full" disabled={save.isPending} onClick={() => save.mutate()}>
          {t(locale, "save")}
        </Button>
      </Panel>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <Kicker>{t(locale, "alerts")}</Kicker>
          <button type="button" className="text-xs text-muted" onClick={() => readAll.mutate()}>
            {t(locale, "markRead")}
          </button>
        </div>
        {notes.data?.rows.length ? (
          <ul className="grid gap-2">
            {notes.data.rows.map((n) => (
              <li key={n.id} className="rounded-xl border border-line bg-surface px-3 py-2.5">
                <p className="text-sm font-medium">{n.title}</p>
                <p className="text-sm text-muted">{n.body}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{t(locale, "noAlerts")}</Empty>
        )}
      </section>
    </div>
  );
}
