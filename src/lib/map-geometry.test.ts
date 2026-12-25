import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { haversineMeters } from "./geo.ts";
import {
  buildSitesGeofenceGeoJson,
  buildWorkerPointGeoJson,
  computeLngLatBounds,
  createEmptyFallbackStyle,
  DEFAULT_MAP_STYLE_DARK,
  DEFAULT_MAP_STYLE_LIGHT,
  geodesicCircleRing,
  isWebGlSupported,
  localizeMapStyle,
  resolveMapStyleUrl,
} from "./map-geometry.ts";

describe("map-geometry — geofence radius accuracy, style config, Arabic localization", () => {
  it("computes closed geodesic circle rings accurate to < 0.05 m across latitudes and radii", () => {
    const cases = [
      { lat: 30.0444, lng: 31.2357, radius: 100 }, // Cairo standard site
      { lat: 24.7136, lng: 46.6753, radius: 250 }, // Riyadh medium site
      { lat: 51.5074, lng: -0.1278, radius: 500 }, // High-latitude large site (Mercator distortion test)
      { lat: -33.8688, lng: 151.2093, radius: 1200 }, // Southern hemisphere
    ];

    for (const c of cases) {
      const ring = geodesicCircleRing(c.lat, c.lng, c.radius, 64);
      assert.equal(ring.length, 65, "64 steps + closing vertex");
      assert.deepEqual(ring[0], ring[ring.length - 1], "Ring must be closed");

      for (const [lng, lat] of ring) {
        const dist = haversineMeters(c.lat, c.lng, lat, lng);
        assert.ok(
          Math.abs(dist - c.radius) < 0.05,
          `Expected vertex distance ${c.radius}m at lat=${c.lat}, got ${dist}m`,
        );
      }

      // Verify GeoJSON [lng, lat] ordering (not [lat, lng])
      const avgLng = ring.slice(0, -1).reduce((s, p) => s + p[0], 0) / 64;
      const avgLat = ring.slice(0, -1).reduce((s, p) => s + p[1], 0) / 64;
      assert.ok(Math.abs(avgLng - c.lng) < 0.01, "Coordinate index 0 must be longitude");
      assert.ok(Math.abs(avgLat - c.lat) < 0.01, "Coordinate index 1 must be latitude");
    }
  });

  it("rejects non-positive or non-finite radii cleanly without throwing", () => {
    assert.deepEqual(geodesicCircleRing(30.0444, 31.2357, 0), []);
    assert.deepEqual(geodesicCircleRing(30.0444, 31.2357, -50), []);
    assert.deepEqual(geodesicCircleRing(Number.NaN, 31.2357, 100), []);
    const fc = buildSitesGeofenceGeoJson([
      { id: 1, name: "Valid", lat: 30.0444, lng: 31.2357, radius_meters: 100 },
      { id: 2, name: "Zero", lat: 30.05, lng: 31.24, radius_meters: 0 },
    ]);
    assert.equal(fc.features.length, 1);
    assert.equal(fc.features[0].geometry.type, "Polygon");
    assert.equal(fc.features[0].properties.radius_meters, 100);
  });

  it("builds worker GeoJSON Point in [lng, lat] order and handles null safely", () => {
    assert.equal(buildWorkerPointGeoJson(null).features.length, 0);
    const fc = buildWorkerPointGeoJson({ lat: 30.0444, lng: 31.2357 });
    assert.equal(fc.features.length, 1);
    assert.deepEqual(fc.features[0].geometry.coordinates, [31.2357, 30.0444]);
  });

  it("resolves OpenFreeMap defaults and honors configurable VITE_MAP_STYLE_URL overrides", () => {
    assert.equal(resolveMapStyleUrl({ theme: "light", env: {} }), DEFAULT_MAP_STYLE_LIGHT);
    assert.equal(resolveMapStyleUrl({ theme: "dark", env: {} }), DEFAULT_MAP_STYLE_DARK);
    assert.equal(
      resolveMapStyleUrl({
        theme: "light",
        env: { VITE_MAP_STYLE_URL: "  https://custom.example/style.json  " },
      }),
      "https://custom.example/style.json",
    );
    // Single VITE_MAP_STYLE_URL overrides both light and dark unless VITE_MAP_STYLE_DARK_URL is set
    assert.equal(
      resolveMapStyleUrl({
        theme: "dark",
        env: { VITE_MAP_STYLE_URL: "https://custom.example/style.json" },
      }),
      "https://custom.example/style.json",
    );
    assert.equal(
      resolveMapStyleUrl({
        theme: "dark",
        env: {
          VITE_MAP_STYLE_URL: "https://custom.example/light.json",
          VITE_MAP_STYLE_DARK_URL: "https://custom.example/dark.json",
        },
      }),
      "https://custom.example/dark.json",
    );
  });

  it("localizes OpenFreeMap text layers to prioritize Arabic name:ar while preserving highway ref shields", () => {
    const sampleStyle = {
      version: 8,
      sources: { openmaptiles: { type: "vector", attribution: "© OpenStreetMap" } },
      layers: [
        { id: "background", type: "background" },
        {
          id: "place_city",
          type: "symbol",
          layout: {
            "text-field": [
              "case",
              ["has", "name:nonlatin"],
              ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]],
              ["coalesce", ["get", "name_en"], ["get", "name"]],
            ],
          },
        },
        {
          id: "highway_name_motorway",
          type: "symbol",
          layout: { "text-field": ["to-string", ["get", "ref"]] },
        },
      ],
    };

    const ar = localizeMapStyle(sampleStyle, "ar");
    const arCity = (ar.layers as Record<string, unknown>[])[1].layout as Record<string, unknown>;
    const arShield = (ar.layers as Record<string, unknown>[])[2].layout as Record<string, unknown>;
    assert.deepEqual(arCity["text-field"], [
      "coalesce",
      ["get", "name:ar"],
      ["get", "name_ar"],
      ["get", "name:nonlatin"],
      ["get", "name"],
    ]);
    assert.deepEqual(arShield["text-field"], ["to-string", ["get", "ref"]]);
    assert.deepEqual(ar.sources, sampleStyle.sources, "Attribution & sources must be preserved");

    const en = localizeMapStyle(sampleStyle, "en");
    const enCity = (en.layers as Record<string, unknown>[])[1].layout as Record<string, unknown>;
    assert.deepEqual(enCity["text-field"], [
      "coalesce",
      ["get", "name:en"],
      ["get", "name_en"],
      ["get", "name:latin"],
      ["get", "name"],
    ]);
  });

  it("provides a valid empty fallback style, bounds helper, and safe SSR WebGL check", () => {
    const fallback = createEmptyFallbackStyle();
    assert.equal(fallback.version, 8);
    assert.deepEqual(fallback.layers, []);
    assert.equal(isWebGlSupported(), false, "Node/SSR environment must safely report false");
    assert.deepEqual(
      computeLngLatBounds([
        { lat: 30.04, lng: 31.23 },
        { lat: 30.06, lng: 31.33 },
      ]),
      [
        [31.23, 30.04],
        [31.33, 30.06],
      ],
    );
  });
});
