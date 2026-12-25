import { memo, useEffect, useState } from "react";
import { Clock, Info } from "lucide-react";
import { type Locale, t } from "@/lib/i18n";
import { computeElapsedMs, formatElapsedHms } from "@/lib/shift-timer";

/**
 * Isolated active-shift timer hero.
 *
 * - Owns its own 1-second interval so parent components (`WorkerApp`,
 *   `AttendanceCard`, `Workspace`) never rerender every second.
 * - Recomputes from `Date.now() - Date.parse(startedAtIso)` on each tick and
 *   immediately on `visibilitychange`, preventing drift across tab sleep.
 * - Never invents a start timestamp when `startTimeReliable` is false (e.g.
 *   shifts started before midnight without a today check-in record).
 */
export const ActiveShiftTimer = memo(function ActiveShiftTimer({
  locale,
  startedAtIso,
  startTimeReliable,
  gpsSummary,
}: {
  locale: Locale;
  startedAtIso: string | null;
  startTimeReliable: boolean;
  gpsSummary?: string | null;
}) {
  const [elapsed, setElapsed] = useState<string>(() => {
    if (!startTimeReliable) return "";
    const diff = computeElapsedMs(startedAtIso);
    return diff == null ? "" : formatElapsedHms(diff);
  });

  useEffect(() => {
    if (!startTimeReliable || !startedAtIso) {
      setElapsed("");
      return;
    }

    const sync = () => {
      const diff = computeElapsedMs(startedAtIso);
      setElapsed(diff == null ? "" : formatElapsedHms(diff));
    };

    sync();
    const interval = window.setInterval(sync, 1000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [startedAtIso, startTimeReliable]);

  const checkedInTimeStr =
    startTimeReliable && startedAtIso
      ? new Date(startedAtIso).toLocaleTimeString(locale === "ar" ? "ar-EG" : [], {
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;

  return (
    <div
      className="wk-map-fallback relative overflow-hidden rounded-xl border border-line px-3.5 py-3.5"
      role="region"
      aria-label={t(locale, "elapsedShiftTime")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent">
          <span className="relative inline-flex size-2" aria-hidden>
            <span className="wk-dot-pulse absolute inset-0 rounded-full bg-[var(--wk-action)]" />
            <span className="relative inline-block size-2 rounded-full bg-[var(--wk-action)]" />
          </span>
          {t(locale, "statusActiveShift")}
        </span>
        {checkedInTimeStr ? (
          <span className="text-[11px] font-medium text-muted">
            {t(locale, "startedAtShort")}{" "}
            <span dir="ltr" className="wk-num font-semibold text-fg">
              {checkedInTimeStr}
            </span>
          </span>
        ) : null}
      </div>

      {startTimeReliable && elapsed ? (
        <p
          dir="ltr"
          data-testid="active-shift-timer"
          className="wk-num mt-1.5 text-3xl font-bold tracking-tight text-fg sm:text-4xl"
        >
          {elapsed}
        </p>
      ) : (
        <div className="mt-1.5">
          <div className="flex items-center gap-2 text-base font-bold text-fg">
            <Clock className="size-4 shrink-0 text-accent" aria-hidden />
            <span>{t(locale, "overnightShiftActive")}</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {t(locale, "overnightStartUnavailable")}
          </p>
        </div>
      )}

      {gpsSummary ? (
        <p className="mt-1.5 text-[11px] font-medium text-muted">{gpsSummary}</p>
      ) : null}

      {startTimeReliable && elapsed ? (
        <p className="mt-2 flex items-start gap-1.5 border-t border-line/70 pt-2 text-[11px] leading-snug text-faint">
          <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span>{t(locale, "elapsedTimerDisclaimer")}</span>
        </p>
      ) : null}
    </div>
  );
});
