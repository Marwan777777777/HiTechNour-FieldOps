import { ClockAlert } from "lucide-react";
import { type Locale, t } from "@/lib/i18n";

/**
 * Today slot for a missed-punch request. Opens the pending review workflow.
 */
export function MissedPunchSlot({
  locale,
  onRequest,
}: {
  locale: Locale;
  onRequest: () => void;
}) {
  return (
    <section
      aria-label={t(locale, "missedPunchSlotTitle")}
      className="wk-card mt-3 min-w-0 border-dashed p-3.5"
      data-slot="missed-punch"
    >
      <div className="flex items-start gap-2.5">
        <ClockAlert className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-fg">{t(locale, "missedPunchSlotTitle")}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">{t(locale, "missedPunchSlotBody")}</p>
          <button
            type="button"
            onClick={onRequest}
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-elevated px-3 text-sm font-semibold text-fg"
          >
            {t(locale, "forgotPunch")}
          </button>
        </div>
      </div>
    </section>
  );
}
