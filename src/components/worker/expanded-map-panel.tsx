import { MapPin, X } from "lucide-react";
import { OpsMap } from "@/components/ops-map";
import { type Locale, t } from "@/lib/i18n";
import type { Site } from "@/lib/server/types";

/**
 * Lazy-mounted MapLibre map panel.
 *
 * - Never mounts OpsMap (and never loads MapLibre or tiles) until `open === true`.
 * - Stays in document flow with isolation so pan/zoom cannot cover the bottom nav.
 */
export function ExpandedMapPanel({
  open,
  locale,
  site,
  workerPos,
  onClose,
}: {
  open: boolean;
  locale: Locale;
  site: Site | null;
  workerPos: { lat: number; lng: number } | null;
  onClose: () => void;
}) {
  if (!open || !site) return null;

  return (
    <div
      className="relative z-0 mt-3 overflow-hidden rounded-xl border border-line bg-elevated"
      role="region"
      aria-label={`${site.name} — ${t(locale, "viewMap")}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <MapPin className="size-4 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 break-words text-xs font-semibold text-fg">{site.name}</span>
          <span dir="ltr" className="wk-num shrink-0 text-[11px] text-muted">
            {site.radius_meters} m
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-line bg-elevated px-2.5 text-xs font-medium text-fg hover:border-line-strong"
        >
          <X className="size-3.5" />
          <span>{t(locale, "closeMap")}</span>
        </button>
      </div>

      <div className="wk-map-fallback relative isolate z-0 max-h-[min(42vh,18rem)] overflow-hidden pb-1">
        <OpsMap
          className="h-52 w-full rounded-none border-0 sm:h-60"
          sites={[site]}
          worker={workerPos}
          locale={locale}
        />
      </div>
    </div>
  );
}
