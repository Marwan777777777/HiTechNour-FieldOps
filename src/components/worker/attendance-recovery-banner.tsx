import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { type Locale, t } from "@/lib/i18n";
import type { HomeData } from "@/lib/server/field";
import type { useAttendanceQueue } from "@/lib/use-attendance-queue";

type AttendanceQueue = ReturnType<typeof useAttendanceQueue>;

export function attendanceErrorCopy(locale: Locale, msg: string): string {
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
  if (msg === "ON_LEAVE") return t(locale, "onLeaveToday");
  if (msg === "SITE_NOT_ASSIGNED" || msg === "SITE_NOT_FOUND") return t(locale, "attendanceSite");
  return t(locale, "attendanceConflict");
}

/**
 * Cohesive attendance synchronization & recovery banner.
 *
 * - Used on non-Today tabs so offline/syncing/rejected/session-expired/legacy
 *   recovery remains accessible everywhere without duplicating Today's card.
 * - Also reused in compact mode inside AttendanceCard when a confirmed active
 *   shift coexists with a pending local check-out or legacy queue notice.
 * - Never alters queue persistence, duplicate guards, retry bounds, or receipts.
 */
export function AttendanceRecoveryBanner({
  queue,
  locale,
  sites,
  recordedShiftSiteName,
  compact = false,
  hideAction = false,
}: {
  queue: AttendanceQueue;
  locale: Locale;
  sites: HomeData["sites"];
  recordedShiftSiteName: string | null;
  compact?: boolean;
  hideAction?: boolean;
}) {
  const { item, busy, storageError, refreshFailed, legacy } = queue;
  const receipt = item?.receipt;
  const rejected = receipt?.outcome === "rejected";
  const accepted = receipt?.outcome === "accepted";
  const sessionExpired = receipt?.code === "SESSION";
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;
  const dismissible = rejected && !refreshFailed && !storageError;

  const queuedSiteName = item
    ? sites.find((s) => s.id === item.attempt.payload.siteId)?.name ?? null
    : null;

  const isCrossSitePending =
    item?.attempt.payload.type === "check_out" &&
    recordedShiftSiteName != null &&
    queuedSiteName != null &&
    recordedShiftSiteName !== queuedSiteName;

  const hasIssue = Boolean(storageError || refreshFailed || item);
  if (!hasIssue && !legacy) return null;

  let badgeLabel = t(locale, "statusSavedOnDevice");
  let borderClass = "border-warn/35 bg-[var(--wk-warn-soft)]";
  let badgeClass = "text-warn";
  let icon = <AlertTriangle className="size-3.5 shrink-0" aria-hidden />;

  if (storageError) {
    badgeLabel = t(locale, "statusAttention");
    borderClass = "border-bad/40 bg-[var(--wk-bad-soft)]";
    badgeClass = "text-bad";
    icon = <AlertCircle className="size-3.5 shrink-0" aria-hidden />;
  } else if (rejected) {
    badgeLabel = t(locale, "statusRejected");
    borderClass = "border-bad/40 bg-[var(--wk-bad-soft)]";
    badgeClass = "text-bad";
    icon = <AlertCircle className="size-3.5 shrink-0" aria-hidden />;
  } else if (sessionExpired) {
    badgeLabel = t(locale, "statusSessionExpired");
    borderClass = "border-warn/40 bg-[var(--wk-warn-soft)]";
    badgeClass = "text-warn";
    icon = <AlertTriangle className="size-3.5 shrink-0" aria-hidden />;
  } else if (accepted) {
    badgeLabel = t(locale, "statusAcceptedRefreshing");
    borderClass = "border-accent/35 bg-[var(--wk-action-soft)]";
    badgeClass = "text-accent";
    icon = <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />;
  } else if (busy) {
    badgeLabel = t(locale, "statusSyncing");
    borderClass = "border-accent/35 bg-[var(--wk-action-soft)]";
    badgeClass = "text-accent";
    icon = <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />;
  } else if (!isOnline) {
    badgeLabel = t(locale, "statusSavedOffline");
    borderClass = "border-warn/35 bg-[var(--wk-warn-soft)]";
    badgeClass = "text-warn";
    icon = <WifiOff className="size-3.5 shrink-0" aria-hidden />;
  } else if (refreshFailed) {
    badgeLabel = t(locale, "statusAttention");
    borderClass = "border-warn/35 bg-[var(--wk-warn-soft)]";
    badgeClass = "text-warn";
    icon = <AlertTriangle className="size-3.5 shrink-0" aria-hidden />;
  }

  function detailMessage(): string | null {
    if (storageError) return t(locale, "attendanceStorage");
    if (!item) return null;
    if (rejected) {
      return `${t(locale, "attendanceRejected")} ${attendanceErrorCopy(locale, receipt?.code ?? "")}`;
    }
    if (accepted) {
      return (item.attempt.kind === "review" || item.attempt.kind === "missed_punch") && receipt?.code !== "approved"
        ? t(locale, item.attempt.kind === "missed_punch" ? "missedPunchSubmitted" : "reviewRequestSubmitted")
        : t(locale, "acceptedRefreshingHint");
    }
    if (sessionExpired) return t(locale, "attendanceSession");
    if (receipt?.code === "RATE_LIMITED") return t(locale, "slowDown");
    return t(locale, "attendancePending");
  }

  const detail = detailMessage();
  const savedAtStr = item
    ? new Date(item.savedAt).toLocaleTimeString(locale === "ar" ? "ar-EG" : [], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className={compact ? "grid gap-2" : "mb-3 grid gap-2"}>
      {legacy ? (
        <div
          className="rounded-xl border border-warn/35 bg-[var(--wk-warn-soft)] px-3 py-2 text-xs text-fg"
          role="status"
        >
          <p className="font-semibold text-warn">{t(locale, "statusAttention")}</p>
          <p className="mt-0.5 leading-relaxed text-muted">{t(locale, "attendanceLegacy")}</p>
        </div>
      ) : null}

      {hasIssue ? (
        <div
          className={`grid gap-2 rounded-xl border p-3 text-xs ${borderClass}`}
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 font-semibold ${badgeClass}`}>
              {icon}
              <span>{badgeLabel}</span>
            </span>
            {item && savedAtStr ? (
              <span dir="ltr" className="wk-num text-[11px] text-muted">
                {savedAtStr}
              </span>
            ) : null}
          </div>

          {item ? (
            <p className="font-semibold text-fg">
              {t(locale, item.attempt.payload.type === "check_in" ? "checkIn" : "checkOut")}
              {queuedSiteName ? ` · ${queuedSiteName}` : ""}
            </p>
          ) : null}

          {isCrossSitePending ? (
            <p className="text-[11px] text-muted">
              {t(locale, "checkedInAtLabel")}:{" "}
              <strong className="text-fg">{recordedShiftSiteName}</strong>
              {" · "}
              {t(locale, "checkingOutAtLabel")}:{" "}
              <strong className="text-fg">{queuedSiteName}</strong>
            </p>
          ) : null}

          {detail ? <p className="leading-relaxed text-muted">{detail}</p> : null}
          {refreshFailed ? <p className="text-muted">{t(locale, "loadError")}</p> : null}

          {!hideAction ? (
            <div className="pt-0.5">
              <button
                type="button"
                disabled={busy}
                onClick={dismissible ? () => void queue.dismiss() : queue.retry}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-fg transition-colors hover:border-line-strong disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden />
                )}
                <span>{t(locale, dismissible ? "reviewAndClose" : "retry")}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
