/**
 * Formats a non-negative millisecond duration as stable tabular `HH:MM:SS`.
 * Always computed from wall-clock difference (`nowMs - startMs`) so tab
 * backgrounding or OS sleep never introduces timer drift.
 */
export function formatElapsedHms(diffMs: number): string {
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "00:00:00";
  const totalSec = Math.floor(diffMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  return [hrs, min, sec].map((v) => String(v).padStart(2, "0")).join(":");
}

export function computeElapsedMs(startedAtIso: string | null, nowMs = Date.now()): number | null {
  if (!startedAtIso) return null;
  const startMs = Date.parse(startedAtIso);
  if (!Number.isFinite(startMs)) return null;
  return Math.max(0, nowMs - startMs);
}
