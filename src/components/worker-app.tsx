import { Workspace } from "./operations";
import { compressImage } from "@/lib/compress-image";
import { Calendar, Clock, FileQuestion, FileText, Home, Info, MapPin, MapPinOff, Palmtree, Phone, Receipt, RefreshCw, User } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Empty, FlagChip, Kicker, Panel } from "@/components/chrome";
import { Skeleton } from "@/components/ui/skeleton";
import { haversineMeters, isInsideGeofence } from "@/lib/geo";
import { type Locale, type Msg, t } from "@/lib/i18n";
import { useAttendanceQueue } from "@/lib/use-attendance-queue";
import {
  loadAssignments,
  loadHistory,
  loadNotifications,
  loadReports,
  loadTeamPunches,
  markNotificationsRead,
  submitReport,
  updateProfile,
  type HomeData,
} from "@/lib/server/field";
import type { AttendanceRequestRow } from "@/lib/server/types";
import { answerSurvey, loadAnnouncements, loadSurveys } from "@/lib/server/comms";
import { myLeave, requestLeave } from "@/lib/server/leave";
import { HoursHeat } from "./hours-heat";
import { OpsMap } from "./ops-map";
import { clientEventId } from "@/lib/utils";
import { getDeviceId, punchMessage, signDeviceProof } from "@/lib/device-bind";
import { PushNudge } from "./alerts-bell";
import { LocationStatusCard, evaluateGpsAdvisory } from "./worker/location-status-card";
import { useGpsAcquisition } from "@/lib/use-gps-acquisition";
import { planPunch } from "@/lib/punch-plan";
import { PrimaryPunchControl } from "./worker/primary-punch-control";
import { ShiftSummaryCard } from "./worker/shift-summary-card";
import { DeviceStatusBanner } from "./worker/device-status-banner";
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

type Tab = "home" | "expenses" | "jobs" | "reports" | "me";

function errorCopy(locale: Locale, msg: string) {
  if (msg === "DEVICE_PENDING") return t(locale, "pendingDevice");
  if (msg === "DEVICE_PENDING_CONFLICT") return t(locale, "devicePendingConflict");
  if (msg === "INVALID_DEVICE_SIGNATURE") return t(locale, "invalidDeviceSignature");
  if (msg === "ACCOUNT_PENDING") return t(locale, "accountPending");
  if (msg === "ALREADY_CHECKED_IN") return t(locale, "alreadyIn");
  if (msg === "NOT_CHECKED_IN") return t(locale, "notIn");
  if (msg === "RATE_LIMITED") return t(locale, "slowDown");
  if (msg === "OUTSIDE_RADIUS") return t(locale, "mustBeInside");
  if (msg === "LOW_ACCURACY") return t(locale, "gpsTooCoarse");
  if (msg === "GPS_ACCURACY_MISSING") return t(locale, "gpsNoAccuracy");
  if (msg === "TENANT_SUSPENDED") return t(locale, "tenantSuspended");
  if (msg.startsWith("LOCKED_OUT")) return t(locale, "lockedOut");
  if (msg === "ON_LEAVE") return t(locale,"onLeaveToday");
  if (msg === "SITE_NOT_ASSIGNED" || msg === "SITE_NOT_FOUND") return t(locale,"attendanceSite");
  return t(locale,"attendanceConflict");
}

function HomeFeed({ locale }: { locale: Locale }) {
  const news = useQuery({ queryKey: ["htn-announcements-me"], queryFn: () => loadAnnouncements() });
  const latest = news.data?.rows[0];
  return (
    <>
      {latest ? (
        <Panel>
          <Kicker>{t(locale, "announcements")}</Kicker>
          <p className="font-display text-base font-semibold">{latest.title}</p>
          <p className="mt-1 text-sm text-muted">{latest.body}</p>
        </Panel>
      ) : null}
      <SurveyList locale={locale} compact />
    </>
  );
}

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

function AttendanceStatus({
  queue,
  locale,
  sites,
  recordedShiftSiteName,
}: {
  queue: AttendanceQueue;
  locale: Locale;
  sites: HomeData["sites"];
  recordedShiftSiteName: string | null;
}) {
  const { item, busy, storageError, refreshFailed } = queue;
  const receipt = item?.receipt;
  const rejected = receipt?.outcome === "rejected";
  const dismissible = rejected && !refreshFailed && !storageError;
  const queuedSiteName = item
    ? sites.find((s) => s.id === item.attempt.payload.siteId)?.name ?? null
    : null;
  const isCrossSitePending =
    item?.attempt.payload.type === "check_out" &&
    recordedShiftSiteName != null &&
    queuedSiteName != null &&
    recordedShiftSiteName !== queuedSiteName;
  function message() {
    if (storageError) return t(locale, "attendanceStorage");
    if (!item) return null;
    if (rejected) {
      return <span className="text-bad">{t(locale, "attendanceRejected")} {errorCopy(locale, receipt.code ?? "")}</span>;
    }
    if (receipt?.outcome === "accepted") {
      return t(locale, item.attempt.kind === "review" && receipt.code !== "approved"
        ? "reviewRequestSubmitted" : "confirmed");
    }
    if (receipt?.code === "SESSION") return t(locale, "attendanceSession");
    if (receipt?.code === "RATE_LIMITED") return t(locale, "slowDown");
    return t(locale, "attendancePending");
  }
  return (
    <>
      {queue.legacy ? <p className="mb-3 text-sm text-warn">{t(locale, "attendanceLegacy")}</p> : null}
      {storageError || refreshFailed || item ? (
        <div className="mb-3 grid gap-2 rounded-lg border border-warn/40 bg-surface p-3 text-sm" role="status">
          {item ? (
            <strong>
              {t(locale, item.attempt.payload.type === "check_in" ? "checkIn" : "checkOut")}
              {queuedSiteName ? ` · ${queuedSiteName}` : ""}
              {" · "}{new Date(item.savedAt).toLocaleString(locale)}
            </strong>
          ) : null}
          {isCrossSitePending ? (
            <span className="text-xs text-muted">
              {t(locale, "checkedInAtLabel")}: <strong className="text-fg">{recordedShiftSiteName}</strong>
              {" · "}
              {t(locale, "checkingOutAtLabel")}: <strong className="text-fg">{queuedSiteName}</strong>
            </span>
          ) : null}
          {message()}
          {refreshFailed ? <span>{t(locale, "loadError")}</span> : null}
          <Button variant="outline" disabled={busy} onClick={dismissible ? queue.dismiss : queue.retry}>
            {t(locale, dismissible ? "close" : "retry")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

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

  const tabs: { id: Tab; label: Msg; icon: typeof Home }[] = [
    { id: "home", label: "today", icon: Home },
    { id: "jobs", label: "tasks", icon: Calendar },
    { id: "reports", label: "reports", icon: FileText },
    { id:"expenses",label:"expenses",icon:Receipt },
    { id: "me", label: "myAccount", icon: User },
  ];

  const ownerKey = `${home.me.tenant_id}:${home.me.user_id}`;

  return (
    <div className={`mx-auto flex max-w-lg flex-col ${embedded ? "" : "min-h-dvh"}`}>
      <main className={`flex-1 overflow-auto px-4 pt-4 ${embedded ? "pb-4" : "pb-24"}`}>
        <AttendanceStatus
          queue={queue}
          locale={locale}
          sites={home.sites}
          recordedShiftSiteName={siteCtx.recordedShiftSite?.name ?? null}
        />
        {tab==="home"&&<>
        <div className="ops mb-4"><div className="ops-row"><h1>{locale==="ar"?"مرحبًا،":"Hello,"} {home.me.full_name.split(" ")[0]}</h1>
        <small>{queue.blocked?(locale==="ar"?"حالة المزامنة قيد المتابعة":"Sync needs attention"):(locale==="ar"?"لا توجد حركات معلقة":"No pending punches")}</small></div>
        <strong>{siteCtx.attendanceSite?.name ?? ""}</strong></div>
        <HomeTab
          home={home}
          locale={locale}
          queue={queue}
          gps={gps}
          siteCtx={siteCtx}
          onSelectManualSite={handleSelectManualSite}
          onSelectCheckoutSite={handleSelectCheckoutSite}
          onLockAttendanceSite={setLockedAttendanceSiteId}
        /></>}
        <div hidden={tab === "me"}>
          <Workspace
            key={ownerKey}
            locale={locale}
            owner={home.me.user_id}
            mobile
            initial={siteCtx.workSite?.id ?? 0}
            selectedSiteId={siteCtx.workSite?.id ?? null}
            onSelectSite={handleWorkspaceSiteChange}
            hideTodaySiteSelect
            today={tab==="home"}
            view={tab==="jobs"?"orders":tab==="me"?"orders":tab}
            jump={k=>setTab(k as Tab)}
          />
        </div>
        {tab==="jobs"&&<JobsTab locale={locale}/>}
        <div hidden={tab !== "reports"}>
          <details>
            <summary className="ops-link">{locale==="ar"?"تقارير ميدانية أخرى":"Other field reports"}</summary>
            <ReportsTab
              key={ownerKey}
              home={home}
              locale={locale}
              selectedSiteId={siteCtx.workSite?.id ?? null}
              active={tab === "reports"}
            />
          </details>
        </div>
        {tab==="me"&&<><MeTab home={home} locale={locale} onHome={onHome}/><details><summary className="ops-link"><Clock size={16}/>{t(locale,"history")}</summary><HistoryTab locale={locale}/></details></>}
      </main>
      <nav className={`${embedded ? "relative" : "fixed inset-x-0 bottom-0 z-20"} border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur`}>
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-xs transition-colors ${
                    active ? "font-semibold text-accent" : "text-faint"
                  }`}
                >
                  {active ? (
                    <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-accent" aria-hidden />
                  ) : null}
                  <Icon className="size-5" strokeWidth={active ? 2.25 : 1.75} />
                  {t(locale, item.label)}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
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
  const isRefining = gps.phase === "acquiring";
  const permState = gps.permState;
  const requestLocation = gps.start;
  const startRefinement = gps.start;
  const didAutoExpand = useRef(false);

  // Picker, review, and cross-site checkout confirmation modals
  const [sitePickerOpen, setSitePickerOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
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
    distance: dist,
    radius: site?.radius_meters ?? 50,
    accuracy: pos?.accuracy ?? null,
    mock: pos?.mock,
  });

  const teamLog = useQuery({
    queryKey: ["htn-team-punches"],
    queryFn: () => loadTeamPunches(),
    refetchInterval: 30_000,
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
      if (!here && plan.mode !== "direct") throw new Error(t(locale, "mustBeInside"));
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

  const selectedAssignments = siteCtx.attendanceSiteAssignments;
  const otherAssignments = siteCtx.otherAssignments;
  const primaryAssignment = selectedAssignments[0] ?? null;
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
    permState,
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
    <div className="grid gap-3.5 pb-2">
      {/* Device approval warning banner */}
      {!deviceApproved ? (
        <DeviceStatusBanner locale={locale} deviceId={home.me.device_id ?? home.me.pending_device_id} />
      ) : null}

      {/* Pending Attendance Review Requests Banner */}
      {home.pendingRequests && home.pendingRequests.length > 0 ? (
        <div className="grid gap-2">
          {home.pendingRequests.map((req: AttendanceRequestRow) => (
            <div
              key={req.id}
              className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-fg"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {t(locale, "attendanceRequests")} · {req.type === "check_in" ? t(locale, "checkIn") : t(locale, "checkOut")}
                </span>
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-mono font-medium text-amber-600 dark:text-amber-400">
                  {t(locale, "pendingReview")}
                </span>
              </div>
              <div className="mt-1 text-muted">
                <span>{req.site_name}</span> ·{" "}
                <span className="font-mono">
                  {new Date(req.attempted_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <p className="mt-1 rounded bg-surface/60 p-1.5 text-muted italic">"{req.reason}"</p>
            </div>
          ))}
        </div>
      ) : null}

      <PushNudge locale={locale} />

      {/* Assigned Site & Shift Details Card */}
      <Panel className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              {home.isCheckedIn ? t(locale, "activeShiftSiteBadge") : t(locale, "assignedWorkplace")}
            </span>
            <h2 className="mt-0.5 truncate text-base font-bold text-fg">
              {site?.name ?? (home.sites.length === 0 ? t(locale, "noSitesAvailable") : t(locale, "noAssignment"))}
            </h2>
          </div>
          {site ? (
            <span className="shrink-0 rounded-full border border-line bg-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
              {t(locale, "siteRadiusLabel")}: {site.radius_meters}m
            </span>
          ) : null}
        </div>

        {siteCtx.needsVisibleChoice && site ? (
          <p className="mt-2 rounded-lg border border-line bg-elevated/70 px-2.5 py-1.5 text-xs text-muted">
            <span className="font-semibold text-fg">
              {siteCtx.attendanceSource === "nearest_suggestion"
                ? `${t(locale, "nearestSuggestionBadge")}: `
                : ""}
            </span>
            {siteCtx.attendanceSource === "nearest_suggestion"
              ? t(locale, "nearestSuggestionHint")
              : t(locale, "multipleSitesPickHint")}
          </p>
        ) : null}

        {isCrossSiteCheckout && recordedShiftSite && site ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs">
            <span className="text-muted">
              {t(locale, "checkedInAtLabel")}: <strong className="text-fg">{recordedShiftSite.name}</strong>
              {" · "}
              {t(locale, "checkingOutAtLabel")}: <strong className="text-fg">{site.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => onSelectCheckoutSite(null)}
              className="font-medium text-accent underline underline-offset-2"
            >
              {t(locale, "returnToShiftSiteBtn")}
            </button>
          </div>
        ) : null}

        {primaryAssignment ? (
          <div className="mt-2 text-xs text-muted">
            <span className="font-medium text-fg">{t(locale, "assignmentToday")}:</span>{" "}
            {primaryAssignment.task ?? primaryAssignment.site_name}
          </div>
        ) : home.todayAssign.length > 0 && site ? (
          <div className="mt-2 text-xs text-muted">{t(locale, "noAssignmentForSite")}</div>
        ) : null}
      </Panel>

      {/* Location & Contextual Primary Attendance Action (driven by presentation-only resolver) */}
      {attendanceState.cardState === "permission_missing" ? (
        <Panel className="grid place-items-center gap-3 p-5 text-center">
          <MapPin className="h-8 w-8 text-primary" />
          <p className="font-display text-base font-semibold">{t(locale, "locEnableBtn")}</p>
          <p className="max-w-xs text-xs text-muted">{t(locale, "locEnableHint")}</p>
          <Button onClick={requestLocation} disabled={gps.checkingPermission} className="h-11 text-sm">
            {gps.checkingPermission ? t(locale, "locChecking") : t(locale, "locEnableBtn")}
          </Button>
        </Panel>
      ) : attendanceState.cardState === "permission_denied" ? (
        <Panel className="grid gap-3 p-4 text-start">
          <div className="flex items-center gap-2 text-rose-500">
            <MapPinOff className="h-5 w-5 shrink-0" />
            <p className="font-display text-base font-semibold text-fg">
              {t(locale, "locPermDeniedTitle")}
            </p>
          </div>
          <p className="text-xs leading-relaxed text-muted">{t(locale, "locPermDeniedBody")}</p>
          <ul className="grid gap-1.5 rounded-lg border border-line bg-elevated/60 p-2.5 text-[11px] leading-relaxed text-muted">
            <li>{t(locale, "locPermStepAndroid")}</li>
            <li>{t(locale, "locPermStepIos")}</li>
          </ul>
          <Button
            onClick={requestLocation}
            disabled={gps.checkingPermission}
            className="mt-1 h-11 w-full text-sm"
          >
            {gps.checkingPermission ? t(locale, "locChecking") : t(locale, "locRetryCheck")}
          </Button>
        </Panel>
      ) : attendanceState.isBlockedOrRecovering &&
        attendanceState.cardState !== "gps_timeout" &&
        attendanceState.cardState !== "gps_unsupported" ? null : (
        <>
          <LocationStatusCard
            locale={locale}
            state={effectiveGpsState}
            accuracy={pos?.accuracy ?? null}
            distanceToBoundary={gpsAdvisory.distanceToBoundary}
            distanceFromCenter={dist != null ? Math.round(dist) : null}
            hideActions
          />

          {/* Single dominant primary action */}
          {attendanceState.primaryAction.kind === "retry_gps" ? (
            <Button
              type="button"
              onClick={startRefinement}
              className="h-14 w-full rounded-2xl text-base font-bold"
            >
              <RefreshCw className="size-4" />
              {t(locale, "retryGps")}
            </Button>
          ) : attendanceState.primaryAction.kind === "request_review" ? (
            <Button
              type="button"
              onClick={() => {
                if (site) onLockAttendanceSite(site.id);
                setReviewOpen(true);
              }}
              disabled={attendanceState.primaryAction.disabled}
              className="h-14 w-full rounded-2xl text-base font-bold"
            >
              <FileQuestion className="size-4" />
              {t(locale, "requestReviewBtn")}
            </Button>
          ) : (
            <PrimaryPunchControl
              locale={locale}
              isCheckedIn={plan.type === "check_out"}
              mode={plan.mode}
              isPending={punch.isPending || submittingReview}
              targetSiteName={site?.name ?? null}
              recordedSiteName={isCrossSiteCheckout ? (recordedShiftSite?.name ?? null) : null}
              disabled={
                attendanceState.primaryAction.disabled ||
                !site ||
                !pos ||
                plan.mode === "blocked" ||
                plan.mode === "waiting" ||
                !deviceApproved ||
                queue.blocked ||
                isRefining
              }
              onPunch={() => {
                if (site) onLockAttendanceSite(site.id);
                if (isCrossSiteCheckout && recordedShiftSite && site) {
                  setCrossSiteConfirmAction(plan.mode === "pending" ? "pending_review" : "punch");
                  return;
                }
                if (plan.mode === "pending") {
                  void handleReviewSubmit(`Auto: GPS accuracy ±${Math.round(pos!.accuracy)}m`);
                } else {
                  punch.mutate();
                }
              }}
            />
          )}

          {/* Non-competing secondary recovery / alternative actions */}
          {attendanceState.secondaryActions.length > 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
              {attendanceState.secondaryActions.includes("retry_gps") ? (
                <button
                  type="button"
                  onClick={startRefinement}
                  className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-muted underline-offset-4 hover:text-fg hover:underline"
                >
                  <RefreshCw className="size-3.5" />
                  {t(locale, "retryGps")}
                </button>
              ) : null}
              {attendanceState.secondaryActions.includes("request_review") ? (
                <button
                  type="button"
                  onClick={() => {
                    if (site) onLockAttendanceSite(site.id);
                    setReviewOpen(true);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-amber-600 underline-offset-4 hover:underline dark:text-amber-400"
                >
                  <FileQuestion className="size-3.5" />
                  {t(locale, "requestReviewBtn")}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {/* Selected site (compact). Full grouped list lives in a bottom sheet. */}
      {home.sites.length > 0 ? (
        <button
          type="button"
          onClick={() => setSitePickerOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-start active:bg-elevated"
        >
          <span className="flex min-w-0 items-center gap-3">
            <MapPin className="size-4 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
                {home.isCheckedIn ? t(locale, "checkingOutAtLabel") : t(locale, "site")}
              </span>
              <span className="block truncate text-sm font-medium text-fg">
                {site?.name ?? t(locale, "selectSite")}
              </span>
            </span>
          </span>
          <span className="shrink-0 text-xs font-medium text-muted">
            {home.isCheckedIn ? t(locale, "checkoutOtherSiteBtn") : t(locale, "changeSite")}
          </span>
        </button>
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
              disabled={punch.isPending || submittingReview || queue.blocked || !pos || !site}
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

      {/* Shift Summary & Recorded Intervals Card */}
      <ShiftSummaryCard
        locale={locale}
        isCheckedIn={attendanceState.activeShift.confirmed}
        timeline={home.timeline}
        todayHours={home.todayHours ?? 0}
      />

      {/* Map preview */}
      {site && pos ? (
        <Panel className="p-3">
          <OpsMap
            className="h-44 w-full rounded-lg"
            sites={[site]}
            worker={{ lat: pos.lat, lng: pos.lng }}
          />
        </Panel>
      ) : null}

      <HomeFeed locale={locale} />

      <Panel>
        <Kicker>{t(locale, "assignmentToday")}</Kicker>
        {selectedAssignments.length > 0 ? (
          <div className="grid gap-2">
            {selectedAssignments.map((a) => (
              <p key={a.id} className="font-display text-lg font-semibold">
                {a.site_name}
                {a.task ? <span className="block text-sm font-normal text-muted">{a.task}</span> : null}
              </p>
            ))}
          </div>
        ) : home.todayAssign.length > 0 && site ? (
          <p className="text-sm text-muted">
            {site.name} · {t(locale, "noAssignmentForSite")}
          </p>
        ) : (
          <p className="text-sm text-muted">{t(locale, "noAssignment")}</p>
        )}
        {otherAssignments.length > 0 ? (
          <div className="mt-3 border-t border-line pt-2.5">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              {t(locale, "otherAssignedSites")}
            </p>
            <div className="flex flex-wrap gap-2">
              {otherAssignments.map((a) => {
                const canSwitch = !home.isCheckedIn && home.sites.some((s) => s.id === a.site_id);
                return canSwitch ? (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onSelectManualSite(a.site_id)}
                    className="rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-start text-xs text-fg hover:border-accent"
                  >
                    <span className="font-semibold">{a.site_name}</span>
                    {a.task ? <span className="ms-1 text-muted">· {a.task}</span> : null}
                  </button>
                ) : (
                  <span
                    key={a.id}
                    className="rounded-lg border border-line bg-elevated/60 px-2.5 py-1.5 text-xs text-muted"
                  >
                    <strong className="text-fg">{a.site_name}</strong>
                    {a.task ? ` · ${a.task}` : ""}
                  </span>
                );
              })}
            </div>
          </div>
        ) : null}
      </Panel>

      <section>
        <Kicker>{t(locale, "todayPunches")}</Kicker>
        {teamLog.isLoading ? (
          <Skeleton className="h-32" />
        ) : (teamLog.data?.rows ?? []).length === 0 ? (
          <Empty>{t(locale, "emptyTimeline")}</Empty>
        ) : (
          <ul className="grid gap-2">
            {teamLog.data!.rows.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{row.full_name}</p>
                  <p className="font-mono text-xs text-faint">
                    {row.type === "check_in" ? t(locale, "checkIn") : t(locale, "checkOut")}
                    {" · "}
                    {row.site_name}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="font-mono text-xs text-muted">
                    {new Date(row.actual_time ?? row.created_at).toLocaleTimeString()}
                  </p>
                  <p className="font-mono text-xs text-faint">{Math.round(row.distance_meters)} m</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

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
    </div>
  );
}

function HistoryTab({ locale }: { locale: Locale }) {
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["htn-history", page],
    queryFn: () => loadHistory({ data: { page } }),
  });
  if (q.isLoading) return <Skeleton className="h-48" />;
  if (!q.data) return <Empty>{t(locale, "loadError")}</Empty>;
  const { monthly, hours, rows, total, pageSize } = q.data;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="grid gap-4">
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

function JobsTab({ locale }: { locale: Locale }) {
  const q = useQuery({
    queryKey: ["htn-jobs"],
    queryFn: () => loadAssignments(),
  });
  const rows = q.data?.rows ?? [];
  const mates = q.data?.teammates ?? [];
  return (
    <div className="grid gap-4">
      <LeavePanel locale={locale} />
      {q.isLoading ? <Skeleton className="h-32" /> : null}
      {!q.isLoading && !rows.length ? <Empty>{t(locale, "noJobs")}</Empty> : null}
      <ul className="grid gap-3">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-line bg-surface p-4 shadow-xs">
            <div className="flex items-start justify-between gap-2">
              <p className="flex items-center gap-2 font-display text-base font-semibold">
                <MapPin className="size-4 text-accent" />
                {row.site_name}
              </p>
              <span className="font-mono text-xs text-muted">
                {row.start_date} → {row.end_date}
              </span>
            </div>
            {row.task ? (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-elevated px-2.5 py-1 text-xs font-medium text-fg">
                <span className="text-muted">{t(locale, "task")}:</span>
                <span>{row.task}</span>
              </div>
            ) : null}
            {row.notes ? (
              <div className="mt-2.5 rounded-lg border border-line bg-elevated/60 p-2.5 text-xs text-muted">
                <p className="font-medium text-fg flex items-center gap-1 mb-1">
                  <Info className="size-3.5 text-accent" />
                  {t(locale, "instructions")}
                </p>
                <p className="leading-relaxed">{row.notes}</p>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <Panel>
        <Kicker>{t(locale, "teamMembers")}</Kicker>
        {mates.length === 0 ? (
          <p className="text-sm text-muted">{t(locale, "noTeammates")}</p>
        ) : (
          <ul className="grid gap-2 text-sm mt-1">
            {mates.map((m) => (
              <li
                key={`${m.full_name}-${m.site_name}`}
                className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2"
              >
                <div>
                  <p className="font-medium text-fg">{m.full_name}</p>
                  <p className="text-xs text-muted">
                    {m.title || "Technician"} · {m.site_name}
                    {m.task ? ` · ${m.task}` : ""}
                  </p>
                </div>
                {m.phone ? (
                  <a
                    href={`tel:${m.phone}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-accent hover:bg-line"
                    title={m.phone}
                  >
                    <Phone className="size-3.5" />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function LeavePanel({ locale }: { locale: Locale }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const [kind, setKind] = useState("annual");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [reason, setReason] = useState("");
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
    <Panel>
      <Kicker>{t(locale, "leave")}</Kicker>
      {q.data?.onLeave ? (
        <p className="mb-3 rounded-lg bg-warn/15 px-3 py-2 text-sm text-warn">{t(locale, "onLeaveToday")}</p>
      ) : null}
      <div className="grid gap-2">
        <select
          className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="annual">{t(locale, "annual")}</option>
          <option value="sick">{t(locale, "sick")}</option>
          <option value="day_off">{t(locale, "dayOff")}</option>
          <option value="emergency">{t(locale, "emergency")}</option>
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <input
          className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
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
              {row.kind} · {row.start_date} → {row.end_date}
            </span>
            <span className="text-faint">{row.status}</span>
          </li>
        ))}
      </ul>
    </Panel>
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

  const targetSite = home.sites.find((s) => s.id === draftSiteId) ?? home.sites[0];
  const q = useQuery({ queryKey: ["htn-reports"], queryFn: () => loadReports(), enabled: active });
  const submit = useMutation({
    mutationFn: () =>
      submitReport({
        data: {
          title,
          body,
          siteId: targetSite?.id,
          kind,
          category: kind === "site_issue" ? category : null,
          priority,
          photoData: photo,
        },
      }),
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
        {targetSite ? (
          <div className="mb-2 flex items-center justify-between rounded-lg border border-line bg-elevated px-3 py-2 text-xs">
            <span className="text-muted">{t(locale, "site")}</span>
            <strong className="text-fg">{targetSite.name}</strong>
          </div>
        ) : null}
        <div className="mb-2 grid grid-cols-2 gap-2">
          <select
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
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
          placeholder={t(locale, "reportTitle")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="mt-2 min-h-28 w-full rounded-lg border border-line bg-elevated px-3 py-2 text-sm"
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
        <Button className="mt-3 w-full" disabled={submit.isPending} onClick={() => submit.mutate()}>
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
