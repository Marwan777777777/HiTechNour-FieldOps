import { assessGpsFix, isInsideGeofence } from "./geo.ts";
import type { GpsAdvisoryState } from "./geo-advisory.ts";

/** At or above this, the fix is almost certainly "approximate location". */
export const APPROXIMATE_ACCURACY_M = 1000;

export type PunchType = "check_in" | "check_out";

export type PunchPlan = {
  type: PunchType;
  /** direct: recorded now. pending: sent for admin approval, unpaid until then.
   * waiting: a check-out request is already pending. blocked: no punch. */
  mode: "direct" | "pending" | "waiting" | "blocked";
};

export function planPunch(input: {
  isCheckedIn: boolean;
  /** Today's pending review requests, newest first. */
  pending: { type: string }[];
  state: GpsAdvisoryState;
  canPunch: boolean;
  distance: number | null;
  radius: number;
  accuracy: number | null;
  mock?: boolean;
  maxAccuracyMeters?: number | null;
}): PunchPlan {
  const latest = input.pending[0]?.type;
  if (input.isCheckedIn && latest === "check_out") return { type: "check_out", mode: "waiting" };

  // The shift only exists as a request so far: the server would refuse a direct
  // check-out, so the check-out has to be a request too.
  const checkInPending = !input.isCheckedIn && latest === "check_in";
  const type: PunchType = input.isCheckedIn || checkInPending ? "check_out" : "check_in";
  const plan = (mode: PunchPlan["mode"]): PunchPlan => ({ type, mode });

  const { distance, radius, accuracy } = input;
  if (input.mock || distance == null || !Number.isFinite(distance) || distance < 0 ||
      !Number.isFinite(radius) || radius <= 0 || accuracy == null ||
      !Number.isFinite(accuracy) || accuracy <= 0) return plan("blocked");
  if (!input.canPunch && input.state !== "indoor_review" &&
      input.state !== "insufficient_accuracy") return plan("blocked");

  // A GPS advisory describes precision, not whether a supervisor is required.
  // Mirror processCheckin's accuracy and overlap checks. Only its receipt confirms a punch.
  const fix = assessGpsFix({
    type, distanceMeters: distance, radiusMeters: radius, accuracyMeters: accuracy,
    maxAccuracyMeters: input.maxAccuracyMeters ?? undefined,
  });
  const overlaps = distance - accuracy <= radius;
  if (!isInsideGeofence(distance, radius, accuracy) && !overlaps) return plan("blocked");
  if (!fix.ok || checkInPending) return plan("pending");
  return plan("direct");
}
