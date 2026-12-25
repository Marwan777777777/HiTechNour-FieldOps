import type { Locale } from "@/lib/i18n";

/** Matches EARTH_RADIUS_M used in haversineMeters (src/lib/geo.ts). */
export const EARTH_RADIUS_M = 6_371_000;

/** Default OpenFreeMap vector styles (commercial use allowed, no API key required). */
export const DEFAULT_MAP_STYLE_LIGHT = "https://tiles.openfreemap.org/styles/positron";
export const DEFAULT_MAP_STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";

export type MapTheme = "light" | "dark";

export type MapStyleEnv = {
  VITE_MAP_STYLE_URL?: string;
  VITE_MAP_STYLE_DARK_URL?: string;
};

/**
 * Resolves the active MapLibre style URL.
 * - `VITE_MAP_STYLE_URL` overrides the default OpenFreeMap style.
 * - Optional `VITE_MAP_STYLE_DARK_URL` overrides dark mode specifically;
 *   otherwise dark mode inherits `VITE_MAP_STYLE_URL` when set or defaults to OpenFreeMap dark.
 */
export function resolveMapStyleUrl(options: {
  theme?: MapTheme;
  env?: MapStyleEnv;
} = {}): string {
  const theme = options.theme ?? "dark";
  const env = options.env ?? (import.meta.env as MapStyleEnv | undefined) ?? {};
  const custom = typeof env.VITE_MAP_STYLE_URL === "string" ? env.VITE_MAP_STYLE_URL.trim() : "";
  const customDark =
    typeof env.VITE_MAP_STYLE_DARK_URL === "string" ? env.VITE_MAP_STYLE_DARK_URL.trim() : "";

  if (theme === "dark") {
    if (customDark) return customDark;
    if (custom) return custom;
    return DEFAULT_MAP_STYLE_DARK;
  }
  return custom || DEFAULT_MAP_STYLE_LIGHT;
}

/**
 * Valid empty MapLibre v8 style used when external style JSON or vector tiles
 * cannot be loaded (offline / blocked network). Lets the blueprint CSS grid
 * show through while geofences, markers, and click-to-pick remain functional.
 */
export function createEmptyFallbackStyle(): Record<string, unknown> {
  return {
    version: 8,
    sources: {},
    layers: [],
  };
}

/**
 * Computes a closed spherical geodesic circle ring in GeoJSON `[lng, lat]` order
 * whose perimeter lies at exact `radiusMeters` from `(lat, lng)` under the same
 * spherical Earth model (`R = 6,371,000 m`) used by `haversineMeters`.
 */
export function geodesicCircleRing(
  lat: number,
  lng: number,
  radiusMeters: number,
  steps = 64,
): [number, number][] {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    !Number.isFinite(radiusMeters) ||
    radiusMeters <= 0 ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return [];
  }

  const n = Math.max(12, Math.floor(steps));
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angularDist = radiusMeters / EARTH_RADIUS_M;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinDist = Math.sin(angularDist);
  const cosDist = Math.cos(angularDist);

  const ring: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const bearing = (2 * Math.PI * i) / n;
    const destLatRad = Math.asin(
      Math.max(-1, Math.min(1, sinLat * cosDist + cosLat * sinDist * Math.cos(bearing))),
    );
    const destLngRad =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * sinDist * cosLat,
        cosDist - sinLat * Math.sin(destLatRad),
      );
    const destLat = (destLatRad * 180) / Math.PI;
    // Normalize longitude into [-180, 180]
    const destLng = ((((destLngRad * 180) / Math.PI) + 540) % 360) - 180;
    ring.push([destLng, destLat]);
  }
  if (ring.length > 0) {
    ring.push([ring[0][0], ring[0][1]]);
  }
  return ring;
}

export type GeofenceSiteInput = {
  id: number;
  name: string;
  lat: number;
  lng: number;
  radius_meters: number;
};

export function buildSitesGeofenceGeoJson(sites: ReadonlyArray<GeofenceSiteInput>) {
  const features = [];
  for (const s of sites) {
    const ring = geodesicCircleRing(s.lat, s.lng, s.radius_meters);
    if (ring.length < 4) continue;
    features.push({
      type: "Feature" as const,
      id: s.id,
      properties: {
        id: s.id,
        name: s.name,
        radius_meters: s.radius_meters,
      },
      geometry: {
        type: "Polygon" as const,
        coordinates: [ring],
      },
    });
  }
  return {
    type: "FeatureCollection" as const,
    features,
  };
}

export function buildWorkerPointGeoJson(worker: { lat: number; lng: number } | null | undefined) {
  if (!worker || !Number.isFinite(worker.lat) || !Number.isFinite(worker.lng)) {
    return {
      type: "FeatureCollection" as const,
      features: [] as Array<{
        type: "Feature";
        properties: Record<string, never>;
        geometry: { type: "Point"; coordinates: [number, number] };
      }>,
    };
  }
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "Point" as const,
          coordinates: [worker.lng, worker.lat] as [number, number],
        },
      },
    ],
  };
}

function expressionUsesName(expr: unknown): boolean {
  if (typeof expr === "string") return /\bname\b|\{name/.test(expr);
  if (!Array.isArray(expr)) return false;
  for (const part of expr) {
    if (typeof part === "string" && (part === "name" || part.startsWith("name:") || part.startsWith("name_"))) {
      return true;
    }
    if (Array.isArray(part) && expressionUsesName(part)) return true;
  }
  return false;
}

function expressionUsesRefOnly(expr: unknown): boolean {
  if (!Array.isArray(expr)) return false;
  const serialized = JSON.stringify(expr);
  return serialized.includes('"ref"') && !expressionUsesName(expr);
}

/**
 * Rewrites OpenMapTiles / OpenFreeMap vector style symbol `text-field` expressions
 * so Arabic mode prioritizes `name:ar` (with `name:nonlatin` and `name` fallbacks)
 * and English mode prioritizes `name:en` / `name_en` / `name:latin`.
 * Leaves highway/road shield `ref` layers and non-name labels untouched.
 */
export function localizeMapStyle<T extends Record<string, unknown>>(style: T, locale: Locale): T {
  const layers = Array.isArray(style.layers) ? style.layers : null;
  if (!layers) return style;

  const localizedExpr =
    locale === "ar"
      ? ["coalesce", ["get", "name:ar"], ["get", "name_ar"], ["get", "name:nonlatin"], ["get", "name"]]
      : ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];

  const nextLayers = layers.map((raw) => {
    if (!raw || typeof raw !== "object") return raw;
    const layer = raw as Record<string, unknown>;
    const layout = layer.layout as Record<string, unknown> | undefined;
    if (!layout || !("text-field" in layout)) return layer;
    const tf = layout["text-field"];
    if (expressionUsesRefOnly(tf) || !expressionUsesName(tf)) return layer;
    return {
      ...layer,
      layout: {
        ...layout,
        "text-field": localizedExpr,
      },
    };
  });

  return {
    ...style,
    layers: nextLayers,
  };
}

/**
 * Computes GeoJSON `[[minLng, minLat], [maxLng, maxLat]]` bounds from points.
 */
export function computeLngLatBounds(
  points: ReadonlyArray<{ lat: number; lng: number }>,
): [[number, number], [number, number]] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  let count = 0;

  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    count++;
  }
  if (count === 0) return null;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

/**
 * Safely detects whether WebGL is available in the current browser environment
 * without leaking a WebGL context slot.
 */
export function isWebGlSupported(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof window.WebGLRenderingContext === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const attrs: WebGLContextAttributes = { failIfMajorPerformanceCaveat: false };
    const gl =
      (canvas.getContext("webgl2", attrs) as WebGL2RenderingContext | null) ||
      (canvas.getContext("webgl", attrs) as WebGLRenderingContext | null) ||
      (canvas.getContext("experimental-webgl", attrs) as WebGLRenderingContext | null);
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
