import { useEffect, useRef, useState } from "react";
import type { GpsPhase, GpsReading } from "./gps-acquisition";
import {
  createGpsPermissionLifecycle,
  type GpsLifecycleController,
  type GpsPermState,
  type GpsPermissionSnapshot,
  type PermissionsLike,
} from "./gps-permission";

export type { GpsPermState };

/**
 * React binding for the GPS acquisition + permission lifecycle controller.
 * Owns watch & permission observation, handles foreground recovery without
 * prompt loops, and ensures previously denied permissions report "denied"
 * immediately instead of stalling on "locating".
 */
export function useGpsAcquisition(): {
  reading: GpsReading | null;
  phase: GpsPhase;
  permState: GpsPermState;
  checkingPermission: boolean;
  start: () => void;
} {
  const [snap, setSnap] = useState<GpsPermissionSnapshot>({
    phase: "idle",
    reading: null,
    permState: "unknown",
    checkingPermission: false,
  });
  const ctlRef = useRef<GpsLifecycleController | null>(null);

  if (!ctlRef.current) {
    const geo =
      typeof navigator !== "undefined" && "geolocation" in navigator
        ? navigator.geolocation
        : null;
    const permissions: PermissionsLike | null =
      typeof navigator !== "undefined" && navigator.permissions?.query
        ? {
            query: async (desc) => {
              const status = await navigator.permissions.query(desc as PermissionDescriptor);
              return {
                get state() {
                  return status.state;
                },
                get onchange() {
                  return status.onchange;
                },
                set onchange(fn) {
                  status.onchange = fn;
                },
              };
            },
          }
        : null;

    ctlRef.current = createGpsPermissionLifecycle({
      geo,
      permissions,
      onChange: setSnap,
    });
  }
  const ctl = ctlRef.current;

  useEffect(() => {
    ctl.init();
    const onVisible = () => {
      if (document.visibilityState === "visible") ctl.handleVisible();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      ctl.dispose();
    };
  }, [ctl]);

  return {
    reading: snap.reading,
    phase: snap.phase,
    permState: snap.permState,
    checkingPermission: snap.checkingPermission,
    start: ctl.requestOrRetry,
  };
}
