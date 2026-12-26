import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileQuestion,
  Loader2,
  LogIn,
  LogOut,
  Map as MapIcon,
  MapPin,
  MapPinOff,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import { type Locale, t } from "@/lib/i18n";
import { APPROXIMATE_ACCURACY_M } from "@/lib/punch-plan";
import type { GpsReading } from "@/lib/gps-acquisition";
import type { ResolvedWorkerSiteContext } from "@/lib/worker-site-selection";
import type {
  AttendanceCardState,
  AttendanceTone,
  WorkerAttendancePresentation,
} from "@/lib/worker-attendance-state";
import { GeofencePreview } from "./geofence-preview";
import { ExpandedMapPanel } from "./expanded-map-panel";
import { ActiveShiftTimer } from "./active-shift-timer";
import { AttendanceRecoveryBanner } from "./attendance-recovery-banner";
import type { HomeData } from "@/lib/server/field";
import type { useAttendanceQueue } from "@/lib/use-attendance-queue";

type AttendanceQueue = ReturnType<typeof useAttendanceQueue>;

function toneStyles(tone: AttendanceTone): {
  pillBg: string;
  pillText: string;
  dot: string;
} {
  if (tone === "ok") {
    return {
      pillBg: "var(--wk-ok-soft)",
      pillText: "var(--wk-ok)",
      dot: "var(--wk-ok)",
    };
  }
  if (tone === "active") {
    return {
      pillBg: "var(--wk-action-soft)",
      pillText: "var(--wk-action)",
      dot: "var(--wk-action)",
    };
  }
  if (tone === "warn") {
    return {
      pillBg: "var(--wk-warn-soft)",
      pillText: "var(--wk-warn)",
      dot: "var(--wk-warn)",
    };
  }
  if (tone === "danger") {
    return {
      pillBg: "var(--wk-bad-soft)",
      pillText: "var(--wk-bad)",
      dot: "var(--wk-bad)",
    };
  }
  if (tone === "info") {
    return {
      pillBg: "var(--wk-action-soft)",
      pillText: "var(--wk-action)",
      dot: "var(--wk-action)",
    };
  }
  return {
    pillBg: "var(--wk-elevated)",
    pillText: "var(--wk-secondary)",
    dot: "var(--wk-faint)",
  };
}

function statusLabel(
  locale: Locale,
  state: AttendanceCardState,
  gpsStatus: WorkerAttendancePresentation["gps"]["status"],
): string {
  switch (state) {
    case "ready_check_in":
      return t(locale, gpsStatus === "verified" ? "statusVerified" : "gpsEstimate");
    case "ready_check_out":
      return t(locale, "statusActiveShift");
    case "eligible_review":
      return t(locale, "approvalNeeded");
    case "weak_gps_blocked":
      return t(locale, "statusWeakGps");
    case "outside_geofence":
      return t(locale, "statusOutside");
    case "gps_acquiring":
      return gpsStatus === "refining"
        ? t(locale, "statusRefining")
        : t(locale, "statusLocating");
    case "gps_timeout":
      return t(locale, "statusTimeout");
    case "gps_unsupported":
      return t(locale, "gpsSchematicUnsupported");
    case "permission_denied":
      return t(locale, "statusDenied");
    case "permission_missing":
      return t(locale, "statusPermissionNeeded");
    case "waiting_for_connection":
      return t(locale, "statusSavedOffline");
    case "saved_on_device":
      return t(locale, "statusSavedOnDevice");
    case "synchronizing":
      return t(locale, "statusSyncing");
    case "review_submitted":
      return t(locale, "pendingReview");
    case "accepted_refreshing":
      return t(locale, "statusAcceptedRefreshing");
    case "rejected":
      return t(locale, "statusRejected");
    case "session_expired":
      return t(locale, "statusSessionExpired");
    case "storage_error":
    case "refresh_failed":
      return t(locale, "statusAttention");
    case "device_pending":
      return t(locale, "statusDevicePending");
    case "awaiting_checkout_review":
      return t(locale, "statusAwaitingReview");
    case "no_sites":
      return t(locale, "statusNoSites");
  }
}

export function AttendanceCard({
  locale,
  siteCtx,
  attendanceState,
  queue,
  sites,
  pos,
  distanceMeters,
  isCheckedIn,
  sitesCount,
  checkingPermission,
  isSubmitting,
  deviceId,
  rejectionReasonText,
  onOpenSitePicker,
  onReturnToShiftSite,
  onPrimaryAction,
  onRetryGps,
  onRequestReview,
  onRequestMissedPunch,
}: {
  locale: Locale;
  siteCtx: ResolvedWorkerSiteContext;
  attendanceState: WorkerAttendancePresentation;
  queue: AttendanceQueue;
  sites: HomeData["sites"];
  pos: GpsReading | null;
  distanceMeters: number | null;
  isCheckedIn: boolean;
  sitesCount: number;
  checkingPermission: boolean;
  isSubmitting: boolean;
  deviceId?: string | null;
  rejectionReasonText?: string | null;
  onOpenSitePicker: () => void;
  onReturnToShiftSite: () => void;
  onPrimaryAction: () => void;
  onRetryGps: () => void;
  onRequestReview: () => void;
  onRequestMissedPunch: () => void;
}) {
  const [mapOpen, setMapOpen] = useState(false);
  const [deniedStepsOpen, setDeniedStepsOpen] = useState(false);

  const site = siteCtx.attendanceSite;
  const recordedShiftSite = siteCtx.recordedShiftSite;
  const isCrossSiteCheckout = siteCtx.isCrossSiteCheckout;

  const canShowMap =
    site != null && Number.isFinite(site.lat) && Number.isFinite(site.lng);
  const canSwitchSite = sitesCount > 1 || (sitesCount > 0 && !site);
  const styles = toneStyles(attendanceState.tone);
  const { cardState, primaryAction, secondaryActions, gps, sync, activeShift } =
    attendanceState;

  const siteDisplayName =
    site?.name ??
    (sitesCount === 0 ? t(locale, "noSitesAvailable") : t(locale, "noAssignment"));

  const kickerText = isCheckedIn
    ? t(locale, "activeShiftSiteBadge")
    : siteCtx.attendanceSource === "nearest_suggestion"
      ? t(locale, "nearestSuggestionBadge")
      : t(locale, "assignedWorkplace");

  // Concise contextual supporting message
  function supportingMessage(): string | null {
    if (cardState === "storage_error") return t(locale, "attendanceStorage");
    if (cardState === "session_expired") return t(locale, "attendanceSession");
    if (cardState === "rejected") {
      return rejectionReasonText
        ? `${t(locale, "attendanceRejected")} ${rejectionReasonText}`
        : t(locale, "attendanceRejected");
    }
    if (cardState === "review_submitted") return t(locale, "reviewRequestSubmitted");
    if (cardState === "accepted_refreshing") return t(locale, "acceptedRefreshingHint");
    if (cardState === "synchronizing") {
      return `${t(locale, "syncingHint")} ${t(locale, "serverTimeNote")}`;
    }
    if (cardState === "waiting_for_connection") {
      return `${
        sync.hasPendingLocalCheckIn
          ? t(locale, "offlineNotConfirmedHint")
          : t(locale, "waitingConnectionHint")
      } ${t(locale, "serverTimeNote")}`;
    }
    if (cardState === "saved_on_device") {
      return `${t(locale, "offlineNotConfirmedHint")} ${t(locale, "serverTimeNote")}`;
    }
    if (cardState === "refresh_failed") return t(locale, "loadError");
    if (cardState === "device_pending") return t(locale, "pendingDeviceBody");
    if (cardState === "awaiting_checkout_review") return t(locale, "pendingReviewRequest");
    if (cardState === "no_sites") return t(locale, "noSitesAvailable");
    if (cardState === "permission_denied") return t(locale, "locPermDeniedBody");
    if (cardState === "permission_missing") return t(locale, "locEnableHint");
    if (cardState === "gps_timeout") return t(locale, "locTimeoutNotice");
    if (cardState === "gps_unsupported") return t(locale, "locUnavailable");
    if (cardState === "gps_acquiring") {
      return gps.status === "refining" && gps.accuracyMeters != null
        ? t(locale, "locRefiningNotice").replace("{acc}", String(gps.accuracyMeters))
        : t(locale, "locTimedOut");
    }
    if (cardState === "outside_geofence") {
      const dist = Math.max(1, gps.distanceToBoundaryMeters ?? 1);
      return t(locale, "locMoveCloser").replace("{dist}", String(dist));
    }
    if (cardState === "eligible_review" && gps.effectiveAdvisoryState === "ready" && attendanceState.supervisorReview.latestPending?.type !== "check_in") return t(locale, "gpsTooCoarse");
    if (cardState === "eligible_review" && !isCheckedIn && attendanceState.supervisorReview.latestPending?.type === "check_in") return t(locale, "checkoutNeedsReview");
    if (cardState === "eligible_review" || cardState === "weak_gps_blocked") {
      const acc = gps.accuracyMeters ?? 0;
      if (acc >= APPROXIMATE_ACCURACY_M) {
        return t(locale, "locPreciseOff").replace("{acc}", String(acc));
      }
      if (gps.effectiveAdvisoryState === "insufficient_accuracy") {
        return t(locale, "locStepOutdoors").replace("{acc}", String(acc));
      }
      return t(locale, "locIndoorReviewNotice").replace("{acc}", String(acc));
    }
    if (gps.isStale) return t(locale, "staleLocationHint");
    if (cardState === "ready_check_in" && gps.status !== "verified") return t(locale, "gpsEstimateHint");
    if (siteCtx.needsVisibleChoice && site) {
      return siteCtx.attendanceSource === "nearest_suggestion"
        ? t(locale, "nearestSuggestionHint")
        : t(locale, "multipleSitesPickHint");
    }
    return null;
  }

  // Primary button label & styling
  function renderPrimaryButton() {
    if (primaryAction.kind === "none") return null;
    if (cardState === "review_submitted" && !queue.refreshFailed) return null;

    const targetSuffix = site ? ` · ${site.name}` : "";
    let label = "";
    let icon = <LogIn className="size-4 shrink-0" />;
    let btnClass = "wk-primary-btn";

    switch (primaryAction.kind) {
      case "punch_check_in":
        label = `${t(locale, "checkIn")}${targetSuffix}`;
        icon = <LogIn className="size-4 shrink-0" />;
        btnClass = "wk-primary-btn";
        break;
      case "punch_check_out":
        label = `${t(locale, "checkOut")}${targetSuffix}`;
        icon = <LogOut className="size-4 shrink-0" />;
        btnClass = "wk-checkout-btn";
        break;
      case "send_for_approval":
        label = `${t(locale, isCheckedIn || attendanceState.supervisorReview.latestPending?.type === "check_in" ? "punchSendOutBtn" : "punchSendInBtn")}${targetSuffix}`;
        icon = isCheckedIn || attendanceState.supervisorReview.latestPending?.type === "check_in" ? (
          <LogOut className="size-4 shrink-0" />
        ) : (
          <LogIn className="size-4 shrink-0" />
        );
        btnClass = "wk-warn-btn";
        break;
      case "enable_location":
        label = checkingPermission ? t(locale, "locChecking") : t(locale, "locEnableBtn");
        icon = <MapPin className="size-4 shrink-0" />;
        btnClass = "wk-primary-btn";
        break;
      case "recheck_permission":
        label = checkingPermission ? t(locale, "locChecking") : t(locale, "locRetryCheck");
        icon = <RefreshCw className="size-4 shrink-0" />;
        btnClass = "wk-primary-btn";
        break;
      case "retry_gps":
        label = t(locale, "retryGps");
        icon = <RefreshCw className="size-4 shrink-0" />;
        btnClass = "wk-primary-btn";
        break;
      case "locating":
        label = t(locale, "statusLocating");
        icon = <Loader2 className="size-4 shrink-0 animate-spin" />;
        btnClass = "border border-line bg-elevated text-muted";
        break;
      case "retry_sync":
        label = cardState === "synchronizing" ? t(locale, "statusSyncing") : t(locale, "retry");
        icon =
          cardState === "synchronizing" ? (
            <Loader2 className="size-4 shrink-0 animate-spin" />
          ) : (
            <RefreshCw className="size-4 shrink-0" />
          );
        btnClass = "wk-primary-btn";
        break;
      case "dismiss_rejection":
        label = t(locale, "reviewAndClose");
        icon = <AlertCircle className="size-4 shrink-0" />;
        btnClass = "border border-bad/40 bg-[var(--wk-bad-soft)] text-bad";
        break;
      case "request_review":
        label = t(locale, "requestReviewBtn");
        icon = <FileQuestion className="size-4 shrink-0" />;
        btnClass = "wk-warn-btn";
        break;
      case "view_pending_review":
        label = t(locale, "punchWaitingBtn");
        icon = <Clock className="size-4 shrink-0" />;
        btnClass = "border border-line bg-elevated text-muted";
        break;
      case "view_device_approval":
        label = t(locale, "pendingDeviceTitle");
        icon = <ShieldAlert className="size-4 shrink-0" />;
        btnClass = "border border-line bg-elevated text-muted";
        break;
    }

    const disabled = primaryAction.disabled || isSubmitting || checkingPermission;

    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onPrimaryAction}
        className={`flex min-h-[52px] w-full min-w-0 items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-center text-sm font-bold leading-snug transition-all active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 ${btnClass}`}
      >
        {isSubmitting ? <Loader2 className="size-4 shrink-0 animate-spin" /> : icon}
        <span className="min-w-0 break-words">{label}</span>
      </button>
    );
  }

  function renderStatusIcon() {
    if (cardState === "ready_check_in" && attendanceState.showGpsReadyBadge) return <CheckCircle2 className="size-3.5 shrink-0" />;
    if (cardState === "ready_check_out") return <Clock className="size-3.5 shrink-0" />;
    if (cardState === "permission_denied") return <MapPinOff className="size-3.5 shrink-0" />;
    if (cardState === "waiting_for_connection") return <WifiOff className="size-3.5 shrink-0" />;
    if (cardState === "device_pending") return <ShieldAlert className="size-3.5 shrink-0" />;
    if (cardState === "gps_acquiring" || cardState === "synchronizing") {
      return <Loader2 className="size-3.5 shrink-0 animate-spin" />;
    }
    if (attendanceState.tone === "warn") return <AlertTriangle className="size-3.5 shrink-0" />;
    if (attendanceState.tone === "danger") return <AlertCircle className="size-3.5 shrink-0" />;
    return <MapPin className="size-3.5 shrink-0" />;
  }

  const support = supportingMessage();
  const checkedInTimeStr = activeShift.checkedInAtIso
    ? new Date(activeShift.checkedInAtIso).toLocaleTimeString(locale === "ar" ? "ar-EG" : [], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const activeGpsSummary =
    activeShift.confirmed && gps.distanceFromCenterMeters != null && gps.accuracyMeters != null
      ? `${gps.distanceFromCenterMeters} m ${t(locale, "distanceFromCenterShort")} · ±${gps.accuracyMeters} m`
      : null;

  const hasCoexistingCheckoutSync =
    activeShift.confirmed && sync.hasPendingLocalCheckOut;
  const showCoexistingRecoveryBanner = hasCoexistingCheckoutSync || queue.legacy;

  return (
    <section
      aria-label={t(locale, "siteAttendance")}
      className="wk-card min-w-0 overflow-hidden p-3.5 shadow-sm sm:p-4"
    >
      {/* Top row: Selected site + integrated picker & View map controls */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-32">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            {kickerText}
          </p>
          <h2 className="mt-0.5 break-words font-display text-lg font-bold leading-snug text-fg">
            {siteDisplayName}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {canSwitchSite ? (
            <button
              type="button"
              onClick={onOpenSitePicker}
              className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-elevated px-2.5 text-xs font-semibold text-fg transition-colors hover:border-line-strong"
              aria-label={
                isCheckedIn ? t(locale, "checkoutOtherSiteBtn") : t(locale, "changeSite")
              }
            >
              <span>
                {isCheckedIn ? t(locale, "otherSite") : t(locale, "switchSite")}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted" />
            </button>
          ) : null}

          {canShowMap ? (
            <button
              type="button"
              onClick={() => setMapOpen((v) => !v)}
              aria-expanded={mapOpen}
              className={`inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                mapOpen
                  ? "border-accent bg-[var(--wk-action-soft)] text-accent"
                  : "border-line bg-elevated text-fg hover:border-line-strong"
              }`}
            >
              <MapIcon className="size-3.5 shrink-0" />
              <span>{t(locale, "viewMap")}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Dual-site cross-site check-out notice */}
      {isCrossSiteCheckout && recordedShiftSite && site ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/35 bg-[var(--wk-warn-soft)] px-3 py-2 text-xs">
          <span className="text-muted">
            {t(locale, "checkedInAtLabel")}:{" "}
            <strong className="text-fg">{recordedShiftSite.name}</strong>
            {" · "}
            {t(locale, "checkingOutAtLabel")}:{" "}
            <strong className="text-fg">{site.name}</strong>
          </span>
          <button
            type="button"
            onClick={onReturnToShiftSite}
            className="font-semibold text-accent underline underline-offset-2"
          >
            {t(locale, "returnToShiftSiteBtn")}
          </button>
        </div>
      ) : null}

      {/* Active shift hero timer OR architectural SVG geofence preview (collapsed when expanded map is open) */}
      {cardState !== "no_sites" && !mapOpen ? (
        <div className="mt-3">
          {activeShift.confirmed ? (
            <ActiveShiftTimer
              locale={locale}
              startedAtIso={activeShift.checkedInAtIso}
              startTimeReliable={!activeShift.startTimeUnavailable && activeShift.checkedInAtIso != null}
              gpsSummary={activeGpsSummary}
            />
          ) : (
            <GeofencePreview
              locale={locale}
              site={site}
              pos={pos}
              distanceMeters={distanceMeters}
              attendanceState={attendanceState}
            />
          )}
        </div>
      ) : null}

      {/* Lazy-mounted MapLibre expanded map (loads 0 tiles until View map is tapped) */}
      <ExpandedMapPanel
        open={mapOpen}
        locale={locale}
        site={site}
        workerPos={
          pos && gps.status !== "permission_denied"
            ? { lat: pos.lat, lng: pos.lng }
            : null
        }
        onClose={() => setMapOpen(false)}
      />

      {/* Status pill + factual telemetry (hidden when ActiveShiftTimer or coexisting recovery banner already owns the status header) */}
      {!(activeShift.confirmed && cardState === "ready_check_out" && !mapOpen) &&
      !hasCoexistingCheckoutSync ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
            style={{ background: styles.pillBg, color: styles.pillText }}
          >
            {renderStatusIcon()}
            <span>{statusLabel(locale, cardState, gps.status)}</span>
          </span>

          {activeShift.confirmed && checkedInTimeStr ? (
            <span className="text-xs font-medium text-muted">
              {t(locale, "checkIn")} ·{" "}
              <span dir="ltr" className="wk-num text-fg">
                {checkedInTimeStr}
              </span>
            </span>
          ) : gps.distanceFromCenterMeters != null && !attendanceState.isBlockedOrRecovering ? (
            <span className="text-xs text-muted">
              <span dir="ltr" className="wk-num font-semibold text-fg">
                {gps.distanceFromCenterMeters} m
              </span>{" "}
              {t(locale, "distanceFromCenterShort")}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Coexisting confirmed active shift + pending offline check-out / legacy queue notice */}
      {showCoexistingRecoveryBanner ? (
        <div className="mt-2.5">
          <AttendanceRecoveryBanner
            compact
            hideAction={hasCoexistingCheckoutSync}
            queue={queue}
            locale={locale}
            sites={sites}
            recordedShiftSiteName={recordedShiftSite?.name ?? null}
          />
        </div>
      ) : null}

      {/* Concise supporting guidance (omitted when coexisting recovery banner already explains the queued check-out) */}
      {support && !hasCoexistingCheckoutSync ? (
        <p role="status" className="mt-2 text-sm leading-relaxed text-muted">{support}</p>
      ) : null}

      {cardState === "outside_geofence" ||
      cardState === "permission_denied" ||
      cardState === "permission_missing" ||
      cardState === "gps_timeout" ||
      cardState === "gps_unsupported" ? (
        <div className="mt-2.5 rounded-xl border border-line bg-elevated/70 p-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            {t(locale, "gpsRecoveryTitle")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {cardState === "outside_geofence"
              ? t(locale, "gpsRecoveryOutside")
              : cardState === "gps_timeout" || cardState === "gps_unsupported"
                ? t(locale, "gpsRecoveryTimeout")
                : t(locale, "gpsRecoveryDenied")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onRetryGps}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-fg"
            >
              <RefreshCw className="size-3.5" />
              {t(locale, "retryGps")}
            </button>
            {canShowMap ? (
              <button
                type="button"
                onClick={() => setMapOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-fg"
              >
                <MapIcon className="size-3.5" />
                {t(locale, "gpsOpenMap")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {queue.refreshFailed && cardState !== "refresh_failed" && !hasCoexistingCheckoutSync && (
        <p role="alert" className="mt-2 text-sm text-warn">{t(locale, "loadError")}</p>
      )}
      {cardState === "device_pending" && deviceId ? (
        <div
          dir="ltr"
          className="wk-num mt-2 truncate rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-[11px] text-faint"
        >
          ID: {deviceId}
        </div>
      ) : null}

      {/* Collapsible Android/iOS steps for denied permission so 390x844 stays compact above the fold */}
      {cardState === "permission_denied" ? (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setDeniedStepsOpen((v) => !v)}
            aria-expanded={deniedStepsOpen}
            className="text-xs font-semibold text-accent underline-offset-4 hover:underline"
          >
            {deniedStepsOpen
              ? t(locale, "hideLocationSteps")
              : t(locale, "showLocationSteps")}
          </button>
          {deniedStepsOpen ? (
            <ul className="mt-2 grid gap-1.5 rounded-xl border border-line bg-elevated p-2.5 text-[11px] leading-relaxed text-muted">
              <li>{t(locale, "locPermStepAndroid")}</li>
              <li>{t(locale, "locPermStepIos")}</li>
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* Single dominant primary action */}
      <div className="mt-3">{renderPrimaryButton()}</div>

      {/* Non-competing secondary recovery / alternative actions */}
      {secondaryActions.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          {secondaryActions.includes("retry_gps") ? (
            <button
              type="button"
              onClick={onRetryGps}
              className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-muted underline-offset-4 hover:text-fg hover:underline"
            >
              <RefreshCw className="size-3.5" />
              <span>{t(locale, "retryGps")}</span>
            </button>
          ) : null}
          {secondaryActions.includes("request_review") ? (
            <button
              type="button"
              onClick={onRequestReview}
              className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-warn underline-offset-4 hover:underline"
            >
              <FileQuestion className="size-3.5" />
              <span>{t(locale, "requestReviewBtn")}</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {secondaryActions.includes("request_missed_punch") || attendanceState.completedToday || attendanceState.activeShift.confirmed ? (
        <button
          type="button"
          onClick={onRequestMissedPunch}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-elevated px-3 text-sm font-semibold text-fg"
        >
          <FileQuestion className="size-4 shrink-0" />
          <span>{t(locale, "forgotPunch")}</span>
        </button>
      ) : null}
    </section>
  );
}
