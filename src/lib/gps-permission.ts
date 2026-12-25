import {
  createGpsAcquisition,
  type GpsController,
  type GpsPhase,
  type GpsReading,
  type GpsSnapshot,
} from "./gps-acquisition.ts";

export type GpsPermState = "unknown" | "granted" | "prompt" | "denied";

export type GpsPermissionSnapshot = {
  reading: GpsReading | null;
  phase: GpsPhase;
  permState: GpsPermState;
  /** True while an explicit user-triggered permission re-check is running. */
  checkingPermission: boolean;
};

export type PermissionStatusLike = {
  state: "granted" | "prompt" | "denied";
  onchange: ((ev: Event) => unknown) | null;
};

export type PermissionsLike = {
  query: (descriptor: { name: "geolocation" }) => Promise<PermissionStatusLike>;
};

type GeoLike = Pick<Geolocation, "watchPosition" | "clearWatch" | "getCurrentPosition">;

export type GpsLifecycleController = {
  /** Initialize permission observation and start GPS if already granted (or if Permissions API is unavailable). */
  init: () => void;
  /** Handle app returning to foreground (visibilityState === "visible"). Never triggers prompt loops. */
  handleVisible: () => void;
  /** Explicit user action (Enable location / Check permission again / Retry GPS). */
  requestOrRetry: () => void;
  /** Clean up watchers and listeners. */
  dispose: () => void;
  snapshot: () => GpsPermissionSnapshot;
};

/**
 * Coordinates Geolocation acquisition with the Permissions API and app
 * foregrounding so:
 * - Previously denied permission immediately reports `permState: "denied"` and
 *   `phase: "denied"` instead of stalling on `"idle"` / `"locating"`.
 * - Restored permission recovers via `PermissionStatus.onchange` OR silently
 *   on foreground return without creating repeated permission-prompt loops.
 * - Unavailable or rejecting Permissions API falls back gracefully.
 */
export function createGpsPermissionLifecycle(opts: {
  geo: GeoLike | null | undefined;
  permissions?: PermissionsLike | null;
  onChange: (snap: GpsPermissionSnapshot) => void;
}): GpsLifecycleController {
  const { geo, permissions, onChange } = opts;

  let disposed = false;
  let permStatus: PermissionStatusLike | null = null;
  let permState: GpsPermState = "unknown";
  let checkingPermission = false;
  let acqSnap: GpsSnapshot = { phase: "idle", reading: null };

  const derive = (): GpsPermissionSnapshot => {
    // Previously denied permission must surface as "denied", never "idle"/"locating".
    const effectivePhase: GpsPhase =
      !geo
        ? "unsupported"
        : permState === "denied"
          ? "denied"
          : acqSnap.phase;
    return {
      reading: permState === "denied" ? null : acqSnap.reading,
      phase: effectivePhase,
      permState,
      checkingPermission,
    };
  };

  let last = derive();
  const emit = () => {
    if (disposed) return;
    const next = derive();
    if (
      next.reading === last.reading &&
      next.phase === last.phase &&
      next.permState === last.permState &&
      next.checkingPermission === last.checkingPermission
    ) {
      return;
    }
    last = next;
    onChange(next);
  };

  const ctl: GpsController = createGpsAcquisition({
    geo,
    onChange: (next) => {
      acqSnap = next;
      if (next.reading) {
        permState = "granted";
        checkingPermission = false;
      } else if (next.phase === "denied") {
        permState = "denied";
        checkingPermission = false;
      } else if (next.phase === "timeout" || next.phase === "unsupported") {
        checkingPermission = false;
      }
      emit();
    },
  });

  const applyPermissionResult = (
    result: PermissionStatusLike,
    { startIfPrompt = false }: { startIfPrompt?: boolean } = {},
  ) => {
    if (disposed) return;
    if (permStatus && permStatus !== result) {
      permStatus.onchange = null;
    }
    permStatus = result;
    permState = result.state;
    result.onchange = () => {
      if (disposed) return;
      permState = result.state;
      checkingPermission = false;
      if (result.state === "granted") {
        ctl.start();
      } else if (result.state === "denied") {
        ctl.stop();
      }
      emit();
    };

    if (result.state === "granted") {
      checkingPermission = false;
      ctl.start();
    } else if (result.state === "denied") {
      ctl.stop();
    } else if (startIfPrompt) {
      // Explicit user click while state is "prompt" -> trigger one geolocation request.
      ctl.start();
    }
    emit();
  };

  const queryPermissionSilent = async () => {
    if (disposed || !geo || !permissions?.query) return;
    try {
      const result = await permissions.query({ name: "geolocation" });
      if (disposed) return;
      applyPermissionResult(result, { startIfPrompt: false });
    } catch {
      // Permissions API failed; if already denied via geolocation error, do not loop.
      if (!disposed && permState !== "denied") {
        ctl.start();
      }
    }
  };

  const init = () => {
    disposed = false;
    if (!geo) {
      ctl.start();
      emit();
      return;
    }
    if (!permissions?.query) {
      ctl.start();
      emit();
      return;
    }
    void queryPermissionSilent();
  };

  const handleVisible = () => {
    if (disposed || !geo) return;
    if (permState === "granted") {
      ctl.start();
      return;
    }
    // When denied or prompt, silently re-check Permissions API (never trigger a prompt loop).
    if (permissions?.query) {
      void queryPermissionSilent();
    }
  };

  const requestOrRetry = () => {
    if (disposed) return;
    if (!geo) {
      ctl.start();
      emit();
      return;
    }
    if (!permissions?.query) {
      checkingPermission = true;
      emit();
      ctl.start();
      return;
    }
    checkingPermission = true;
    emit();
    void permissions
      .query({ name: "geolocation" })
      .then((result) => {
        if (disposed) return;
        applyPermissionResult(result, { startIfPrompt: true });
        if (result.state === "denied") {
          // Probe geolocation once on explicit user tap in case OS permission
          // changed before Permissions API updated; if still denied, ctl stops cleanly.
          ctl.start();
        }
      })
      .catch(() => {
        if (disposed) return;
        ctl.start();
      })
      .finally(() => {
        if (!disposed) {
          checkingPermission = false;
          emit();
        }
      });
  };

  const dispose = () => {
    disposed = true;
    if (permStatus) {
      permStatus.onchange = null;
      permStatus = null;
    }
    ctl.stop();
  };

  return {
    init,
    handleVisible,
    requestOrRetry,
    dispose,
    snapshot: () => last,
  };
}
