import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  createGpsPermissionLifecycle,
  type GpsPermissionSnapshot,
  type PermissionStatusLike,
  type PermissionsLike,
} from "./gps-permission.ts";
import { GPS_CONFIG, gpsReadingAgeMs, isGpsReadingStale } from "./gps-acquisition.ts";

type PosCb = (p: GeolocationPosition) => void;
type ErrCb = (e: GeolocationPositionError) => void;

function makeFakeGeo() {
  const watchers = new Map<number, { ok: PosCb; err: ErrCb }>();
  const oneShots: { ok: PosCb; err: ErrCb }[] = [];
  let nextId = 1;
  let watchCalls = 0;
  let oneShotCalls = 0;
  const geo = {
    watchPosition(ok: PosCb, err: ErrCb) {
      watchCalls += 1;
      const id = nextId++;
      watchers.set(id, { ok, err });
      return id;
    },
    clearWatch(id: number) {
      watchers.delete(id);
    },
    getCurrentPosition(ok: PosCb, err: ErrCb) {
      oneShotCalls += 1;
      oneShots.push({ ok, err });
    },
  };
  return {
    geo: geo as unknown as Geolocation,
    watchers,
    oneShots,
    counts: () => ({ watchCalls, oneShotCalls }),
    fireWatch: (p: GeolocationPosition) => [...watchers.values()].forEach((w) => w.ok(p)),
    failAll: (err: GeolocationPositionError) => {
      [...watchers.values()].forEach((w) => w.err(err));
      oneShots.splice(0).forEach((o) => o.err(err));
    },
  };
}

function makePos(accuracy = 12, ageMs = 0) {
  return {
    timestamp: Date.now() - ageMs,
    coords: {
      latitude: 30.0444,
      longitude: 31.2357,
      accuracy,
      altitude: null,
      speed: null,
      heading: null,
      altitudeAccuracy: null,
    },
  } as unknown as GeolocationPosition;
}

function makeDeniedErr() {
  return {
    code: 1,
    message: "denied",
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  } as GeolocationPositionError;
}

function makePermissions(initialState: PermissionStatusLike["state"]) {
  let state = initialState;
  let statusObj: PermissionStatusLike = { state, onchange: null };
  let queryCalls = 0;
  const permissions: PermissionsLike = {
    async query() {
      queryCalls += 1;
      statusObj = { state, onchange: null };
      return statusObj;
    },
  };
  return {
    permissions,
    setState(next: PermissionStatusLike["state"], fireEvent = false) {
      state = next;
      statusObj.state = next;
      if (fireEvent) statusObj.onchange?.(new Event("change"));
    },
    queryCalls: () => queryCalls,
  };
}

const flush = () => new Promise<void>((r) => queueMicrotask(r));

describe("GPS permission lifecycle & staleness", () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  });
  afterEach(() => {
    mock.timers.reset();
  });

  it("previously denied permission immediately reports denied (never Locating) and does not call geolocation", async () => {
    const fake = makeFakeGeo();
    const perm = makePermissions("denied");
    const seen: GpsPermissionSnapshot[] = [];
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: perm.permissions,
      onChange: (s) => seen.push(s),
    });

    ctl.init();
    await flush();

    const snap = ctl.snapshot();
    assert.equal(snap.permState, "denied");
    assert.equal(snap.phase, "denied");
    assert.equal(snap.reading, null);
    assert.deepEqual(fake.counts(), { watchCalls: 0, oneShotCalls: 0 });
    assert.ok(seen.every((s) => s.phase !== "acquiring"), "must never enter acquiring/locating when denied");
  });

  it("recovers automatically when permission is restored via PermissionStatus.onchange", async () => {
    const fake = makeFakeGeo();
    const perm = makePermissions("denied");
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: perm.permissions,
      onChange: () => {},
    });

    ctl.init();
    await flush();
    assert.equal(ctl.snapshot().phase, "denied");

    // User enables location in browser settings -> onchange fires "granted".
    perm.setState("granted", true);
    assert.equal(ctl.snapshot().permState, "granted");
    assert.equal(ctl.snapshot().phase, "acquiring");

    fake.fireWatch(makePos(10));
    assert.equal(ctl.snapshot().phase, "settled");
    assert.equal(ctl.snapshot().reading?.accuracy, 10);
  });

  it("recovers on foreground return (visibilitychange) when OS did not fire onchange, without prompt loops", async () => {
    const fake = makeFakeGeo();
    const perm = makePermissions("denied");
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: perm.permissions,
      onChange: () => {},
    });

    ctl.init();
    await flush();
    assert.equal(ctl.snapshot().phase, "denied");

    // Foreground return while STILL denied -> silently re-checks Permissions API, ZERO geolocation prompts.
    ctl.handleVisible();
    await flush();
    assert.equal(ctl.snapshot().phase, "denied");
    assert.deepEqual(fake.counts(), { watchCalls: 0, oneShotCalls: 0 });

    // User switches to OS Settings, grants location (no onchange fired), returns to app.
    perm.setState("granted", false);
    ctl.handleVisible();
    await flush();
    assert.equal(ctl.snapshot().permState, "granted");
    assert.equal(ctl.snapshot().phase, "acquiring");

    fake.fireWatch(makePos(14));
    assert.equal(ctl.snapshot().phase, "settled");
    assert.equal(ctl.snapshot().reading?.accuracy, 14);
  });

  it("foreground return while in prompt state never triggers automatic permission prompt loops", async () => {
    const fake = makeFakeGeo();
    const perm = makePermissions("prompt");
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: perm.permissions,
      onChange: () => {},
    });

    ctl.init();
    await flush();
    assert.equal(ctl.snapshot().permState, "prompt");
    assert.deepEqual(fake.counts(), { watchCalls: 0, oneShotCalls: 0 });

    ctl.handleVisible();
    await flush();
    assert.equal(ctl.snapshot().permState, "prompt");
    assert.deepEqual(fake.counts(), { watchCalls: 0, oneShotCalls: 0 });

    // Explicit user click triggers geolocation once.
    ctl.requestOrRetry();
    await flush();
    assert.equal(fake.counts().watchCalls, 1);
  });

  it("unavailable Permissions API falls back gracefully and does not loop on foreground after denial", async () => {
    const fake = makeFakeGeo();
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: null,
      onChange: () => {},
    });

    ctl.init();
    assert.equal(fake.counts().watchCalls, 1);

    fake.failAll(makeDeniedErr());
    assert.equal(ctl.snapshot().permState, "denied");
    assert.equal(ctl.snapshot().phase, "denied");

    // Returning to foreground must not re-prompt in a loop.
    ctl.handleVisible();
    assert.equal(fake.counts().watchCalls, 1);
  });

  it("rejecting Permissions API query falls back cleanly without crashing", async () => {
    const fake = makeFakeGeo();
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: { query: () => Promise.reject(new Error("unsupported")) },
      onChange: () => {},
    });

    ctl.init();
    await flush();
    assert.equal(ctl.snapshot().phase, "acquiring");
    fake.fireWatch(makePos(15));
    assert.equal(ctl.snapshot().phase, "settled");
    assert.equal(ctl.snapshot().permState, "granted");
  });

  it("handles React StrictMode double init (init -> dispose -> init) cleanly", async () => {
    const fake = makeFakeGeo();
    const perm = makePermissions("granted");
    const ctl = createGpsPermissionLifecycle({
      geo: fake.geo,
      permissions: perm.permissions,
      onChange: () => {},
    });

    ctl.init();
    ctl.dispose();
    ctl.init();
    await flush();

    assert.equal(ctl.snapshot().permState, "granted");
    assert.equal(ctl.snapshot().phase, "acquiring");
    fake.fireWatch(makePos(11));
    assert.equal(ctl.snapshot().phase, "settled");
  });

  it("detects stale GPS readings past GPS_CONFIG.bestStaleMs", () => {
    const now = Date.now();
    const fresh = { gpsFixAt: new Date(now - 20_000).toISOString() };
    const stale = { gpsFixAt: new Date(now - GPS_CONFIG.bestStaleMs - 5_000).toISOString() };

    assert.equal(gpsReadingAgeMs(fresh, now), 20_000);
    assert.equal(isGpsReadingStale(fresh, now), false);
    assert.equal(isGpsReadingStale(stale, now), true);
    assert.equal(isGpsReadingStale(null, now), false);
  });
});
