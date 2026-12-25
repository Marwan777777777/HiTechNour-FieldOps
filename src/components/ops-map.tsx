import { useEffect, useRef, useState } from "react";
import { type Locale, t } from "@/lib/i18n";
import {
  buildSitesGeofenceGeoJson,
  buildWorkerPointGeoJson,
  computeLngLatBounds,
  createEmptyFallbackStyle,
  isWebGlSupported,
  localizeMapStyle,
  type MapTheme,
  resolveMapStyleUrl,
} from "@/lib/map-geometry";
import { cn } from "@/lib/utils";

export type MapSite = {
  id: number;
  name: string;
  lat: number;
  lng: number;
  radius_meters: number;
};

export type MapPerson = {
  user_id: string;
  full_name: string;
  lat: number;
  lng: number;
  site_name?: string | null;
  on_site?: boolean;
  created_at?: string;
  punch_type?: string;
};

type Props = {
  sites?: MapSite[];
  people?: MapPerson[];
  worker?: { lat: number; lng: number } | null;
  pickable?: boolean;
  onPick?: (c: { lat: number; lng: number }) => void;
  className?: string;
  legend?: boolean;
  locale?: Locale;
};

const GEOFENCE_SOURCE_ID = "htn-geofences";
const GEOFENCE_FILL_LAYER_ID = "htn-geofences-fill";
const GEOFENCE_LINE_LAYER_ID = "htn-geofences-line";
const WORKER_SOURCE_ID = "htn-worker-point";
const WORKER_CIRCLE_LAYER_ID = "htn-worker-point-circle";
const DEFAULT_CENTER: [number, number] = [31.2357, 30.0444];
const STYLE_FETCH_TIMEOUT_MS = 6000;

type MapLibreModule = typeof import("maplibre-gl");

async function loadMapLibre(): Promise<MapLibreModule | null> {
  if (import.meta.env.SSR) return null;
  const [mod, workerUrlMod] = await Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
    import("maplibre-gl/dist/maplibre-gl.css"),
  ]);
  if (workerUrlMod.default) {
    mod.setWorkerUrl(workerUrlMod.default);
  }
  return mod;
}

function readDocumentTheme(): MapTheme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function readDocumentLocale(): Locale {
  if (typeof document === "undefined") return "en";
  return document.documentElement.lang === "ar" || document.documentElement.dir === "rtl"
    ? "ar"
    : "en";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function formatSeen(iso?: string, locale: Locale = "en") {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(locale === "ar" ? "ar-EG" : undefined, {
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  });
}

async function fetchLocalizedStyle(
  styleUrl: string,
  locale: Locale,
  signal: AbortSignal,
): Promise<{ style: import("maplibre-gl").StyleSpecification; fallback: boolean }> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  signal.addEventListener("abort", onParentAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), STYLE_FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(styleUrl, { signal: controller.signal });
    if (!res.ok) {
      return {
        style: createEmptyFallbackStyle() as unknown as import("maplibre-gl").StyleSpecification,
        fallback: true,
      };
    }
    const json = (await res.json()) as Record<string, unknown>;
    if (!json || typeof json !== "object" || !Array.isArray(json.layers)) {
      return {
        style: createEmptyFallbackStyle() as unknown as import("maplibre-gl").StyleSpecification,
        fallback: true,
      };
    }
    const localized = localizeMapStyle(json, locale);
    return {
      style: localized as unknown as import("maplibre-gl").StyleSpecification,
      fallback: false,
    };
  } catch {
    return {
      style: createEmptyFallbackStyle() as unknown as import("maplibre-gl").StyleSpecification,
      fallback: true,
    };
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", onParentAbort);
  }
}

export function OpsMap({
  sites = [],
  people = [],
  worker,
  pickable,
  onPick,
  className,
  legend,
  locale,
}: Props) {
  const effectiveLocale = locale ?? readDocumentLocale();
  const [theme, setTheme] = useState<MapTheme>(() => readDocumentTheme());
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  const [styleReadyCount, setStyleReadyCount] = useState(0);

  const el = useRef<HTMLDivElement>(null);
  const mlRef = useRef<MapLibreModule | null>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const markersRef = useRef<import("maplibre-gl").Marker[]>([]);
  const popupRef = useRef<import("maplibre-gl").Popup | null>(null);
  const onPickRef = useRef(onPick);
  const userMoved = useRef(false);
  const loadedStyleKeyRef = useRef<string>("");
  const styleLoadedRef = useRef(false);
  onPickRef.current = onPick;

  const styleUrl = resolveMapStyleUrl({ theme });
  const styleKey = `${styleUrl}::${effectiveLocale}`;

  // Track light/dark document theme changes so basemap switches smoothly.
  useEffect(() => {
    if (typeof document === "undefined") return;
    setTheme(readDocumentTheme());
    const observer = new MutationObserver(() => {
      setTheme(readDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  // Initialize MapLibre lazily on the client; gracefully fall back if WebGL is unavailable.
  useEffect(() => {
    if (!el.current) return;
    if (!isWebGlSupported()) {
      setWebglUnavailable(true);
      return;
    }
    setWebglUnavailable(false);

    let cancelled = false;
    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    const abortController = new AbortController();
    let canvasEl: HTMLCanvasElement | null = null;

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      if (!cancelled) setWebglUnavailable(true);
    };

    void (async () => {
      const ml = await loadMapLibre();
      if (!ml || cancelled || !el.current || !el.current.isConnected || mapRef.current) return;
      mlRef.current = ml;

      const initial = await fetchLocalizedStyle(styleUrl, effectiveLocale, abortController.signal);
      if (cancelled || !el.current || !el.current.isConnected) return;
      setTilesUnavailable(initial.fallback);
      loadedStyleKeyRef.current = styleKey;

      let map: import("maplibre-gl").Map;
      try {
        map = new ml.Map({
          container: el.current,
          style: initial.style,
          center: DEFAULT_CENTER,
          zoom: 10,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
        });
      } catch {
        if (!cancelled) setWebglUnavailable(true);
        return;
      }

      mapRef.current = map;
      const isRtl = effectiveLocale === "ar";
      map.addControl(new ml.NavigationControl({ showCompass: false }), isRtl ? "top-left" : "top-right");
      map.addControl(
        new ml.AttributionControl({ compact: false }),
        isRtl ? "bottom-left" : "bottom-right",
      );

      canvasEl = map.getCanvas();
      canvasEl.addEventListener("webglcontextlost", onContextLost);

      map.on("dragstart", (ev) => {
        if (ev.originalEvent) userMoved.current = true;
      });
      map.on("zoomstart", (ev) => {
        if (ev.originalEvent) userMoved.current = true;
      });
      map.on("click", (ev) => {
        if (pickable) {
          onPickRef.current?.({ lat: ev.lngLat.lat, lng: ev.lngLat.lng });
        }
      });
      map.on("style.load", () => {
        if (!cancelled) {
          styleLoadedRef.current = true;
          setStyleReadyCount((c) => c + 1);
        }
      });
      map.on("error", (ev) => {
        if (cancelled) return;
        const errMsg = String(ev?.error?.message ?? "");
        if (/webgl/i.test(errMsg)) {
          setWebglUnavailable(true);
          return;
        }
        // Tile or style network errors never block attendance or overlays.
        setTilesUnavailable(true);
      });

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          if (rafId !== null) cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(() => {
            if (!cancelled && mapRef.current === map) {
              map.resize();
            }
          });
        });
        resizeObserver.observe(el.current);
      }

      rafId = requestAnimationFrame(() => {
        if (!cancelled && mapRef.current === map) {
          map.resize();
        }
      });
    })();

    return () => {
      cancelled = true;
      abortController.abort();
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      if (canvasEl) canvasEl.removeEventListener("webglcontextlost", onContextLost);
      popupRef.current?.remove();
      popupRef.current = null;
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
      userMoved.current = false;
      loadedStyleKeyRef.current = "";
      styleLoadedRef.current = false;
    };
    // Re-initialize only when `pickable` or `effectiveLocale` changes (control corners depend on RTL).
    // Theme changes update the style in place in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickable, effectiveLocale]);

  // Swap basemap style cleanly if light/dark theme changes while mounted.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || webglUnavailable) return;
    if (loadedStyleKeyRef.current === styleKey) return;

    const controller = new AbortController();
    loadedStyleKeyRef.current = styleKey;
    void fetchLocalizedStyle(styleUrl, effectiveLocale, controller.signal).then((next) => {
      if (controller.signal.aborted || mapRef.current !== map) return;
      setTilesUnavailable(next.fallback);
      styleLoadedRef.current = false;
      map.setStyle(next.style);
    });
    return () => controller.abort();
  }, [styleKey, styleUrl, effectiveLocale, webglUnavailable]);

  // Sync geofence polygons, worker GPS point, site/people DOM markers, and camera bounds.
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!map || !ml || webglUnavailable || styleReadyCount === 0 || !styleLoadedRef.current) return;

    const geofenceData = buildSitesGeofenceGeoJson(sites);
    const workerData = buildWorkerPointGeoJson(worker);

    const existingGeo = map.getSource(GEOFENCE_SOURCE_ID) as
      | import("maplibre-gl").GeoJSONSource
      | undefined;
    if (existingGeo) {
      existingGeo.setData(geofenceData);
    } else {
      map.addSource(GEOFENCE_SOURCE_ID, { type: "geojson", data: geofenceData });
      map.addLayer({
        id: GEOFENCE_FILL_LAYER_ID,
        type: "fill",
        source: GEOFENCE_SOURCE_ID,
        paint: {
          "fill-color": "#54d7e7",
          "fill-opacity": 0.16,
        },
      });
      map.addLayer({
        id: GEOFENCE_LINE_LAYER_ID,
        type: "line",
        source: GEOFENCE_SOURCE_ID,
        paint: {
          "line-color": "#54d7e7",
          "line-width": 2,
          "line-opacity": 0.92,
        },
      });
    }

    const existingWorker = map.getSource(WORKER_SOURCE_ID) as
      | import("maplibre-gl").GeoJSONSource
      | undefined;
    if (existingWorker) {
      existingWorker.setData(workerData);
    } else {
      map.addSource(WORKER_SOURCE_ID, { type: "geojson", data: workerData });
      map.addLayer({
        id: WORKER_CIRCLE_LAYER_ID,
        type: "circle",
        source: WORKER_SOURCE_ID,
        paint: {
          "circle-radius": 7,
          "circle-color": "#4a8ff0",
          "circle-stroke-color": "#e8edf5",
          "circle-stroke-width": 2,
        },
      });
    }

    // Rebuild lightweight DOM markers cleanly.
    popupRef.current?.remove();
    popupRef.current = null;
    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const showPopup = (lngLat: [number, number], text: string) => {
      popupRef.current?.remove();
      popupRef.current = new ml.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 14,
        className: "htn-map-popup",
      })
        .setLngLat(lngLat)
        .setText(text)
        .addTo(map);
    };
    const hidePopup = () => {
      popupRef.current?.remove();
      popupRef.current = null;
    };

    const boundsPoints: { lat: number; lng: number }[] = [];

    for (const s of sites) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
      const tip = `${s.name} · ${s.radius_meters}m`;
      const wrapper = document.createElement("div");
      wrapper.className = "htn-site-marker";
      wrapper.style.zIndex = "1";
      wrapper.title = tip;

      const dot = document.createElement("div");
      dot.className = "htn-site-dot";
      const label = document.createElement("span");
      label.className = "htn-site-label";
      label.textContent = s.name;
      wrapper.append(dot, label);

      wrapper.addEventListener("mouseenter", () => showPopup([s.lng, s.lat], tip));
      wrapper.addEventListener("mouseleave", hidePopup);

      const isRtl = effectiveLocale === "ar";
      const marker = new ml.Marker({
        element: wrapper,
        anchor: isRtl ? "right" : "left",
        offset: isRtl ? [8, 0] : [-8, 0],
      })
        .setLngLat([s.lng, s.lat])
        .addTo(map);
      markersRef.current.push(marker);
      boundsPoints.push({ lat: s.lat, lng: s.lng });
    }

    for (const p of people) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      const on = Boolean(p.on_site);
      const seen = formatSeen(p.created_at, effectiveLocale);
      const tip = [
        p.full_name,
        on ? t(effectiveLocale, "mapOnSite") : t(effectiveLocale, "mapLastLocation"),
        p.site_name,
        seen,
      ]
        .filter(Boolean)
        .join(" · ");

      const wrapper = document.createElement("div");
      wrapper.className = "htn-worker-marker";
      wrapper.style.zIndex = on ? "3" : "2";
      wrapper.title = tip;

      const dot = document.createElement("div");
      dot.className = `htn-worker-dot ${on ? "is-on" : "is-last"}`;
      dot.textContent = initials(p.full_name);
      wrapper.append(dot);

      wrapper.addEventListener("mouseenter", () => showPopup([p.lng, p.lat], tip));
      wrapper.addEventListener("mouseleave", hidePopup);

      const marker = new ml.Marker({
        element: wrapper,
        anchor: "center",
      })
        .setLngLat([p.lng, p.lat])
        .addTo(map);
      markersRef.current.push(marker);
      boundsPoints.push({ lat: p.lat, lng: p.lng });
    }

    if (worker && Number.isFinite(worker.lat) && Number.isFinite(worker.lng)) {
      boundsPoints.push({ lat: worker.lat, lng: worker.lng });
    }

    // Also include geofence extents in bounds when showing a single site + worker or multiple sites
    // so the full circle fits comfortably in view.
    if (boundsPoints.length && !userMoved.current) {
      if (boundsPoints.length === 1) {
        map.jumpTo({
          center: [boundsPoints[0].lng, boundsPoints[0].lat],
          zoom: pickable ? 15.5 : 13,
        });
      } else {
        const ringPoints = geofenceData.features.flatMap((f) =>
          f.geometry.coordinates[0].map(([lng, lat]) => ({ lat, lng })),
        );
        const bounds = computeLngLatBounds([...boundsPoints, ...ringPoints]);
        if (bounds) {
          map.fitBounds(bounds, { padding: 48, maxZoom: 16, animate: false });
        }
      }
    }
  }, [styleReadyCount, sites, people, worker, pickable, effectiveLocale, webglUnavailable]);

  const onSite = people.filter((p) => p.on_site).length;

  return (
    <div
      className={cn("ops-map ops-map-gl relative", pickable && "is-pickable", className)}
      data-map-engine="maplibre"
      data-map-fallback={webglUnavailable ? "webgl" : tilesUnavailable ? "tiles" : "none"}
    >
      {webglUnavailable ? (
        <div
          className="flex h-full w-full flex-col justify-between p-4 text-xs"
          role="status"
          aria-live="polite"
        >
          <div className="rounded-lg border border-line bg-surface/92 p-3">
            <p className="font-semibold text-fg">
              {t(effectiveLocale, "mapWebglUnavailableTitle")}
            </p>
            <p className="mt-1 text-muted">{t(effectiveLocale, "mapWebglUnavailableBody")}</p>
          </div>
          {sites.length > 0 || people.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5 overflow-y-auto">
              {sites.slice(0, 4).map((s) => (
                <div
                  key={s.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface/90 px-2 py-1 text-[11px] text-fg"
                >
                  <i className="inline-block size-2 rounded-full bg-[#54d7e7]" />
                  <span className="font-medium">{s.name}</span>
                  <span dir="ltr" className="font-mono text-muted">
                    {s.lat.toFixed(4)}, {s.lng.toFixed(4)} · {s.radius_meters}m
                  </span>
                </div>
              ))}
              {people.slice(0, 3).map((p) => (
                <div
                  key={`${p.user_id}-${p.created_at ?? ""}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface/90 px-2 py-1 text-[11px] text-fg"
                >
                  <i
                    className={cn(
                      "inline-block size-2 rounded-full",
                      p.on_site ? "bg-[#6ee7b7]" : "bg-[#4a8ff0]",
                    )}
                  />
                  <span className="font-medium">{p.full_name}</span>
                  <span dir="ltr" className="font-mono text-muted">
                    {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div ref={el} className="absolute inset-0" />
      )}

      {!webglUnavailable && tilesUnavailable ? (
        <div
          className="pointer-events-none absolute top-2.5 start-2.5 z-[4] max-w-[75%] rounded-md border border-line bg-surface/90 px-2.5 py-1 text-[11px] font-medium text-muted shadow-xs"
          role="status"
        >
          {t(effectiveLocale, "mapTilesUnavailable")}
        </div>
      ) : null}

      {legend ? (
        <div className="htn-map-legend">
          <span>
            <i className="htn-leg-site" /> {sites.length} sites
          </span>
          <span>
            <i className="htn-leg-on" /> {onSite} on site
          </span>
          <span>
            <i className="htn-leg-last" /> {people.length} last locations
          </span>
        </div>
      ) : null}
    </div>
  );
}
