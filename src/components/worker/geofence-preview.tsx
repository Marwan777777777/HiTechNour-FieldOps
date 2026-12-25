import { useId } from "react";
import { type Locale, t } from "@/lib/i18n";
import type { GpsReading } from "@/lib/gps-acquisition";
import type { Site } from "@/lib/server/types";
import type { WorkerAttendancePresentation } from "@/lib/worker-attendance-state";

function formatDistance(meters: number): string {
  const rounded = Math.max(0, Math.round(meters));
  if (rounded >= 1000) return `${(rounded / 1000).toFixed(1)} km`;
  return `${rounded} m`;
}

export function GeofencePreview({
  locale,
  site,
  pos,
  distanceMeters,
  attendanceState,
}: {
  locale: Locale;
  site: Site | null;
  pos: GpsReading | null;
  distanceMeters: number | null;
  attendanceState: WorkerAttendancePresentation;
}) {
  const uid = useId().replace(/:/g, "");
  const gridId = `wk-grid-${uid}`;
  const W = 320;
  const H = 104;
  const cx = W / 2;
  const cy = H / 2;

  const hasValidSite =
    site != null &&
    Number.isFinite(site.lat) &&
    Number.isFinite(site.lng) &&
    Number.isFinite(site.radius_meters) &&
    site.radius_meters > 0;

  const hasValidPos =
    pos != null &&
    Number.isFinite(pos.lat) &&
    Number.isFinite(pos.lng) &&
    Number.isFinite(pos.accuracy) &&
    pos.accuracy > 0 &&
    attendanceState.gps.status !== "permission_denied";

  const radiusM = hasValidSite ? site.radius_meters : 100;

  let workerPoint: {
    x: number;
    y: number;
    accPx: number;
    clamped: boolean;
  } | null = null;
  let fencePx = 32;

  if (hasValidSite && hasValidPos) {
    const dyM = (pos.lat - site.lat) * 111_320;
    const dxM = (pos.lng - site.lng) * 111_320 * Math.cos((site.lat * Math.PI) / 180);
    const rawDist = Math.hypot(dxM, dyM);

    // Choose scale so geofence and worker position share true relative proportions.
    const maxRx = 112;
    const maxRy = 38;
    let scale = 34 / radiusM;
    if (rawDist > radiusM * 1.15) {
      const targetScale = Math.min(maxRy / Math.max(Math.abs(dyM), 1), maxRx / Math.max(Math.abs(dxM), 1));
      scale = Math.min(scale, Math.max(14 / radiusM, targetScale * 0.85));
    }
    fencePx = Math.max(14, Math.min(36, radiusM * scale));

    const rawX = dxM * scale;
    const rawY = -dyM * scale; // north is up
    const clampRatio = Math.max(Math.abs(rawX) / maxRx, Math.abs(rawY) / maxRy, 1);
    const clamped = clampRatio > 1;
    const x = cx + rawX / clampRatio;
    const y = cy + rawY / clampRatio;
    const accPx = Math.max(6, Math.min(46, pos.accuracy * scale));

    workerPoint = { x, y, accPx, clamped };
  }

  const tone = attendanceState.tone;
  const dotColor =
    tone === "ok"
      ? "var(--wk-ok)"
      : tone === "danger"
        ? "var(--wk-bad)"
        : tone === "warn"
          ? "var(--wk-warn)"
          : "var(--wk-action)";

  const schematicTag =
    attendanceState.gps.status === "permission_denied"
      ? t(locale, "gpsSchematicDenied")
      : attendanceState.gps.status === "permission_missing"
        ? t(locale, "gpsSchematicPrompt")
        : attendanceState.gps.status === "unsupported"
          ? t(locale, "gpsSchematicUnsupported")
          : t(locale, "gpsSchematicNoFix");

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-line"
      style={{ background: "var(--wk-blueprint-bg)" }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-[100px] w-full select-none"
        role="img"
        aria-label={
          site
            ? `${site.name} · ${site.radius_meters} m`
            : t(locale, "gpsSchematicNoFix")
        }
      >
        <defs>
          <pattern id={gridId} width="16" height="16" patternUnits="userSpaceOnUse">
            <path
              d="M 16 0 L 0 0 0 16"
              fill="none"
              stroke="var(--wk-grid)"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>

        <rect width={W} height={H} fill={`url(#${gridId})`} />

        {/* Subtle axis hairlines through site center */}
        <line
          x1={0}
          y1={cy}
          x2={W}
          y2={cy}
          stroke="var(--wk-grid-strong)"
          strokeWidth="0.75"
          strokeDasharray="3 4"
        />
        <line
          x1={cx}
          y1={0}
          x2={cx}
          y2={H}
          stroke="var(--wk-grid-strong)"
          strokeWidth="0.75"
          strokeDasharray="3 4"
        />

        {/* Actual geofence boundary ring (dashed when schematic / no GPS fix) */}
        <circle
          cx={cx}
          cy={cy}
          r={fencePx}
          fill="var(--wk-ring-fill)"
          stroke="var(--wk-ring)"
          strokeWidth="1.5"
          strokeDasharray={workerPoint ? undefined : "4 3"}
        />

        {/* Site center marker */}
        <circle cx={cx} cy={cy} r="3" fill="var(--wk-action)" />
        <circle
          cx={cx}
          cy={cy}
          r="6.5"
          fill="none"
          stroke="var(--wk-action)"
          strokeOpacity="0.45"
          strokeWidth="1"
        />

        {/* Real relative worker position & GPS accuracy ring (never fabricated) */}
        {workerPoint ? (
          <g>
            <line
              x1={cx}
              y1={cy}
              x2={workerPoint.x}
              y2={workerPoint.y}
              stroke={dotColor}
              strokeOpacity="0.55"
              strokeWidth="1"
              strokeDasharray="2.5 2.5"
            />
            <circle
              cx={workerPoint.x}
              cy={workerPoint.y}
              r={workerPoint.accPx}
              fill={dotColor}
              fillOpacity="0.12"
              stroke={dotColor}
              strokeOpacity="0.42"
              strokeWidth="1"
            />
            <circle
              cx={workerPoint.x}
              cy={workerPoint.y}
              r="5"
              fill={dotColor}
              className="wk-dot-pulse"
            />
            <circle
              cx={workerPoint.x}
              cy={workerPoint.y}
              r="4.2"
              fill={dotColor}
              stroke="var(--wk-surface)"
              strokeWidth="1.75"
            />
          </g>
        ) : null}
      </svg>

      {/* Corner factual telemetry overlays */}
      <div className="pointer-events-none absolute inset-x-2 top-1.5 flex items-center justify-between gap-2 text-[10px] font-medium">
        {hasValidSite ? (
          <span
            dir="ltr"
            className="wk-num rounded bg-surface/85 px-1.5 py-0.5 text-muted backdrop-blur-[2px]"
          >
            R {site.radius_meters} m
          </span>
        ) : (
          <span />
        )}
        <span
          dir={hasValidPos ? "ltr" : undefined}
          className={`${hasValidPos ? "wk-num" : ""} rounded bg-surface/85 px-1.5 py-0.5 text-fg backdrop-blur-[2px]`}
        >
          {hasValidPos ? `±${Math.round(pos.accuracy)} m` : schematicTag}
        </span>
      </div>

      {hasValidPos && distanceMeters != null ? (
        <div className="pointer-events-none absolute bottom-1.5 end-2">
          <span
            dir="ltr"
            className="wk-num rounded bg-surface/85 px-1.5 py-0.5 text-[10px] font-medium text-muted backdrop-blur-[2px]"
          >
            {formatDistance(distanceMeters)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
