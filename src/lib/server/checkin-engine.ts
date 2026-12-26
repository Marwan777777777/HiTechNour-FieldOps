import { randomUUID } from "node:crypto";
import {
  CHECKIN_RATE_LIMIT,
  DEFAULT_MAX_GPS_ACCURACY_M,
  assessGpsFix,
  STALE_SHIFT_HOURS,
  cairoDate,
  haversineMeters,
  isImpossibleTravel,
  isInsideGeofence,
  isLikelySpoofedGps,
  isOffHours,
  primaryFlag,
} from "@/lib/geo";
import { withTransaction, type Sql } from "@/lib/db";
import { approvedLeaveToday } from "./leave";
import { proofOk } from "./device";
import type { Profile, Site } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class FieldError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "FieldError";
  }
}

export type CheckinPayload = {
  siteId: number;
  lat: number;
  lng: number;
  accuracy?: number;
  altitude?: number | null;
  speed?: number | null;
  mock?: boolean;
  deviceId: string;
  devicePublicKey?: string;
  deviceSignature?: string;
  webauthnId?: string;
  type: "check_in" | "check_out";
  clientEventId: string;
  gpsFixAt?: string | null;
};

export type CheckinResult = {
  id: number;
  type: string;
  distance_meters: number;
  status: string;
  flagged: boolean;
  flag_reason: string | null;
  created_at: string;
  site_name: string;
  site_id: number;
  isCheckedIn: boolean;
  replayed: boolean;
};

function validate(payload: CheckinPayload) {
  if (!payload.siteId || !Number.isFinite(payload.lat) || !Number.isFinite(payload.lng)) {
    throw new FieldError("BAD_REQUEST", "siteId and valid lat/lng are required.");
  }
  if (payload.lat < -90 || payload.lat > 90 || payload.lng < -180 || payload.lng > 180) {
    throw new FieldError("BAD_REQUEST", "siteId and valid lat/lng are required.");
  }
  if (!payload.deviceId || payload.deviceId.length > 200) {
    throw new FieldError("BAD_REQUEST", "deviceId is required.");
  }
  if (!UUID_RE.test(payload.clientEventId)) {
    throw new FieldError("BAD_REQUEST", "clientEventId must be a UUID.");
  }
  if (payload.type !== "check_in" && payload.type !== "check_out") {
    throw new FieldError("BAD_REQUEST", "type must be check_in or check_out.");
  }
}

export { proofOk };

type Tx = Parameters<Parameters<typeof withTransaction>[0]>[0];

async function autoCloseStale(tx: Tx, userId: string) {
  const prev = await tx<{
    id: number;
    type: string;
    site_id: number;
    lat: number | null;
    lng: number | null;
    actual_time: string;
    device_id: string;
  }>`
    select id, type, site_id, lat, lng, actual_time::text as actual_time, device_id
    from checkins where user_id = ${userId} and is_reversed = false
    order by actual_time desc, id desc limit 1`;
  const last = prev[0];
  if (!last || last.type !== "check_in") return last ?? null;
  const opened = new Date(last.actual_time).getTime();
  const ageH = (Date.now() - opened) / 3_600_000;
  if (ageH < STALE_SHIFT_HOURS) return last;
  const closedAt = new Date(opened + STALE_SHIFT_HOURS * 3_600_000);
  await tx`
    insert into checkins (
      user_id, site_id, type, client_event_id, lat, lng, distance_meters, status,
      device_id, device_matched, flagged, flag_reason, auto_closed, source, actual_time, created_at
    ) values (
      ${userId}, ${last.site_id}, ${"check_out"}, ${randomUUID()},
      ${last.lat}, ${last.lng}, ${0}, ${"inside"},
      ${last.device_id}, ${true}, ${false}, ${null}, ${true}, ${"gps"}, ${closedAt.toISOString()}, ${closedAt.toISOString()}
    )`;
  await tx`insert into activity_logs (user_id, kind, detail)
    values (${userId}, ${"auto_checkout"}, ${`stale ${STALE_SHIFT_HOURS}h`})`;
  return { ...last, type: "check_out" as const };
}

export async function validateDeviceBinding(
  sql: Sql,
  userId: string,
  payload: CheckinPayload,
  me: Profile,
): Promise<void> {
  const signed = proofOk(payload);
  const signedPub = signed ? payload.devicePublicKey! : null;
  const wa = payload.webauthnId ?? null;

  if (!signed) {
    throw new FieldError("INVALID_DEVICE_SIGNATURE", "Valid device signature is required.");
  }

  // 1. Worker has no device bound yet
  if (!me.device_id) {
    if (me.device_approved) {
      // First-time binding on pre-approved profile (e.g. newly created worker)
      await sql`update profiles
        set device_id = ${payload.deviceId},
            device_public_key = ${signedPub},
            device_webauthn_id = coalesce(${wa}, device_webauthn_id),
            pending_device_id = null,
            pending_device_public_key = null,
            pending_device_webauthn_id = null,
            device_bound_at = coalesce(device_bound_at, now())
        where user_id = ${userId}`;
      return;
    }
    // Profile is not pre-approved: record pending device and require admin approval
    if (me.pending_device_id && me.pending_device_id !== payload.deviceId) {
      throw new FieldError(
        "DEVICE_PENDING_CONFLICT",
        "Another device is already awaiting approval. Contact your administrator to approve or reset the device request.",
      );
    }
    const updated = await sql<{ user_id: string }>`update profiles
      set pending_device_id = ${payload.deviceId},
          pending_device_public_key = ${signedPub},
          pending_device_webauthn_id = coalesce(${wa}, pending_device_webauthn_id)
      where user_id = ${userId}
        and (pending_device_id is null or pending_device_id = ${payload.deviceId})
      returning user_id`;
    if (!updated[0]) {
      throw new FieldError(
        "DEVICE_PENDING_CONFLICT",
        "Another device is already awaiting approval. Contact your administrator to approve or reset the device request.",
      );
    }
    throw new FieldError(
      "DEVICE_PENDING",
      "This phone is waiting for admin approval. You cannot check in yet.",
    );
  }

  // 2. Punch is from the registered device
  if (me.device_id === payload.deviceId) {
    if (!me.device_approved) {
      throw new FieldError(
        "DEVICE_PENDING",
        "This phone is waiting for admin approval. You cannot check in yet.",
      );
    }
    if (me.device_public_key && me.device_public_key !== signedPub) {
      throw new FieldError("INVALID_DEVICE_SIGNATURE", "Device key does not match approved device.");
    }
    if (!me.device_public_key && signedPub) {
      // Backfill public key for existing approved device
      await sql`update profiles
        set device_public_key = ${signedPub},
            device_webauthn_id = coalesce(${wa}, device_webauthn_id)
        where user_id = ${userId}`;
    }
    return;
  }

  // 3. Changed or unregistered device attempting to check in on an account with an approved device
  // Must NOT replace the active device or auto-approve! Record as pending and block check-in.
  if (me.pending_device_id && me.pending_device_id !== payload.deviceId) {
    throw new FieldError(
      "DEVICE_PENDING_CONFLICT",
      "Another device is already awaiting approval. Contact your administrator to approve or reset the device request.",
    );
  }
  const updated = await sql<{ user_id: string }>`update profiles
    set pending_device_id = ${payload.deviceId},
        pending_device_public_key = ${signedPub},
        pending_device_webauthn_id = coalesce(${wa}, pending_device_webauthn_id)
    where user_id = ${userId}
      and (pending_device_id is null or pending_device_id = ${payload.deviceId})
    returning user_id`;
  if (!updated[0]) {
    throw new FieldError(
      "DEVICE_PENDING_CONFLICT",
      "Another device is already awaiting approval. Contact your administrator to approve or reset the device request.",
    );
  }
  throw new FieldError(
    "DEVICE_PENDING",
    "This phone is waiting for admin approval. You cannot check in yet.",
  );
}

// Resolve the committed event before applying today's leave or assignment
// rules. A retry must not be mistaken for a new punch after a shift changes.
async function replay(sql: Sql, userId: string, payload: CheckinPayload) {
  const [row] = await sql<CheckinResult & { matches: boolean; is_reversed: boolean }>`
    select c.id, c.type, c.distance_meters, c.status, c.flagged, c.flag_reason,
           c.actual_time::text as created_at, s.name as site_name, c.site_id, c.is_reversed,
           (c.type = ${payload.type} and c.site_id = ${payload.siteId}
             and c.device_id = ${payload.deviceId} and c.source = 'gps'
             and c.lat = ${payload.lat} and c.lng = ${payload.lng}
             and c.accuracy_meters is not distinct from ${payload.accuracy ?? null}::float8) as matches
    from checkins c join sites s on s.id = c.site_id and s.tenant_id = c.tenant_id
    where c.user_id = ${userId} and c.client_event_id = ${payload.clientEventId}`;
  if (!row) return;
  const { matches, is_reversed, ...event } = row;
  if (!matches) throw new FieldError("EVENT_ID_CONFLICT", "Event conflict");
  if (is_reversed) throw new FieldError("REVERSED", "Attendance reversed");
  const [last] = await sql<{ type: string }>`
    select type from checkins where user_id = ${userId} and is_reversed = false
    order by actual_time desc, id desc limit 1`;
  return { ...event, isCheckedIn: last?.type === "check_in", replayed: true };
}

export async function processCheckin(
  userId: string,
  payload: CheckinPayload,
): Promise<CheckinResult> {
  validate(payload);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();

  const meRows = await sql<Profile>`select p.* from profiles p join organizations o on o.id = p.tenant_id
    where p.user_id = ${userId} and o.status in ('active','trial')`;
  const me = meRows[0];
  if (!me) throw new FieldError("NO_PROFILE", "No profile");
  if (!me.active) throw new FieldError("ACCOUNT_PENDING", "Account is not active.");
  if (me.role === "ceo") throw new FieldError("FORBIDDEN", "CEO cannot punch attendance.");

  // A lost response may be retried after device approval has changed.
  // A matching signed receipt is read-only and must not rebind the device.
  if (me.device_id !== payload.deviceId || !me.device_approved) {
    if (proofOk(payload)) {
      const committed = await replay(sql, userId, payload);
      if (committed) return committed;
    }
  }
  await validateDeviceBinding(sql, userId, payload, me);

  return withTransaction(async (tx) => {
    const locked = await tx<Profile>`
      select p.* from profiles p join organizations o on o.id = p.tenant_id
      where p.user_id = ${userId} and p.active and o.status in ('active','trial')
      for update of p for share of o`;
    const user = locked[0];
    if (!user) throw new FieldError("NO_PROFILE", "No profile");

    const previousReceipt = await replay(tx, userId, payload);
    if (previousReceipt) return previousReceipt;

    const onLeave = await approvedLeaveToday(tx, userId);
    if (onLeave) {
      throw new FieldError("ON_LEAVE", "You are on approved leave today.");
    }

    // Scoped to the worker's tenant: a site id from another company is simply
    // "not found" (the 0014 trigger would refuse the insert anyway).
    const siteRows = await tx<Site & { max_gps_accuracy_m: number | null }>`
      select s.id, s.name, s.address, s.lat, s.lng, s.radius_meters, s.active,
             o.max_gps_accuracy_m
      from sites s join organizations o on o.id = s.tenant_id
      where s.id = ${payload.siteId} and s.active = true and s.tenant_id = ${user.tenant_id}`;
    const site = siteRows[0];
    if (!site) throw new FieldError("SITE_NOT_FOUND", "Site not found.");

    // If the admin has assigned this worker to specific site(s) for today,
    // that's the only place they can START a new check-in - not just what
    // the dropdown happens to show, since a tampered request could
    // otherwise send any active siteId regardless of what the UI offers.
    // A worker with no assignment for today falls back to any active site,
    // since not every shift is pre-assigned. This only gates check-in: a
    // check-out is allowed at any active site, so a reassignment mid-shift
    // can never leave an open shift that no one can close from the app.
    if (payload.type === "check_in") {
      const todaysAssignments = await tx<{ site_id: number }>`
        select site_id from assignments
        where user_id = ${userId}
          and start_date <= ${cairoDate()}::date
          and end_date >= ${cairoDate()}::date
          and coalesce(status, 'published') = 'published'`;
      if (
        todaysAssignments.length > 0 &&
        !todaysAssignments.some((a) => a.site_id === payload.siteId)
      ) {
        throw new FieldError(
          "SITE_NOT_ASSIGNED",
          "You're assigned to a different site today. Check in there instead.",
        );
      }
    }

    await autoCloseStale(tx, userId);

    const prev = await tx<{
      type: string;
      site_id: number;
      lat: number | null;
      lng: number | null;
      actual_time: string;
      accuracy_meters: number | null;
    }>`
      select type, site_id, lat, lng, actual_time::text as actual_time, accuracy_meters
      from checkins where user_id = ${userId} and is_reversed = false
      order by actual_time desc, id desc limit 1`;
    const previous = prev[0];

    if (payload.type === "check_in" && previous?.type === "check_in") {
      throw new FieldError("ALREADY_CHECKED_IN", "You are already checked in.");
    }
    if (payload.type === "check_out" && previous?.type !== "check_in") {
      throw new FieldError("NOT_CHECKED_IN", "You are not currently checked in.");
    }
    // A worker may check in at the company and check out from ANY active site
    // (or the other way round), so there is deliberately no "same site"
    // check here. The site passed with a check-out is where they left from.

    const recent = await tx<{ c: number }>`
      select count(*)::int as c from checkins
      where user_id = ${userId}
        and created_at > now() - interval '10 minutes'`;
    if ((recent[0]?.c ?? 0) >= CHECKIN_RATE_LIMIT) {
      throw new FieldError("RATE_LIMITED", "Too many check-in attempts. Please slow down.");
    }

    const history = await tx<{ lat: number | null; lng: number | null; accuracy_meters: number | null }>`
      select lat, lng, accuracy_meters from checkins
      where user_id = ${userId} and is_reversed = false
      order by actual_time desc, id desc limit 4`;

    const dist = haversineMeters(payload.lat, payload.lng, site.lat, site.lng);
    // Accuracy gate first (server-side Haversine distance vs. the tenant's GPS
    // policy). Never trust the client's own geofence verdict.
    const gps = assessGpsFix({
      type: payload.type,
      distanceMeters: dist,
      radiusMeters: site.radius_meters,
      accuracyMeters: payload.accuracy,
      maxAccuracyMeters: site.max_gps_accuracy_m ?? DEFAULT_MAX_GPS_ACCURACY_M,
    });
    if (!gps.ok) {
      throw new FieldError(
        gps.code,
        gps.code === "LOW_ACCURACY"
          ? `GPS accuracy ±${Math.round(payload.accuracy ?? 0)} m is too low for ${site.name}. Turn on precise location or send the punch for approval.`
          : "This phone did not report GPS accuracy. Turn on precise location and try again.",
      );
    }
    // A raw dist <= radius comparison ignores that every GPS fix carries its
    // own uncertainty: a "reliable" 80-90m-accuracy reading is still only
    // known to within +/-80-90m, so a worker genuinely standing at the site
    // can get a raw distance just outside the radius from noise alone.
    // Crediting the reading's own accuracy as extra slack lets the GPS's
    // uncertainty circle overlap the geofence before we call it "outside" -
    // this is what previously made check-ins pass reliably on precise
    // phones (10-20m accuracy) but fail intermittently on cheaper phones or
    // near tall buildings (80-100m accuracy), for workers standing in the
    // same spot.
    const status = isInsideGeofence(dist, site.radius_meters, payload.accuracy) ? "inside" : "outside";
    // A fix this imprecise (network/cell-tower fallback, common when a phone
    // is on battery-saver location mode or has "approximate location"
    // permission instead of "precise") can be kilometers off true position
    // through no fault of the worker. Rejecting the check-in outright on a
    // reading this untrustworthy would block a legitimate employee standing
    // right at the site - so only hard-block "outside" when the fix is
    // precise enough that the verdict is actually meaningful. An unreliable
    // fix still goes through below and comes out flagged as low_accuracy
    // (see the reordered primaryFlag), so an admin reviews the real
    // accuracy value instead of the app silently deciding "definitely
    // outside" from a number it can't trust.
    // Even an imprecise fix must have its uncertainty circle at least touch
    // the geofence; one that is entirely elsewhere is "outside" regardless.
    const circleMissesSite = dist - (payload.accuracy ?? 0) > site.radius_meters;
    if (status === "outside" && (!gps.lowAccuracy || circleMissesSite)) {
      throw new FieldError(
        "OUTSIDE_RADIUS",
        `You are ${Math.round(dist)} m from ${site.name}. Move inside the ${site.radius_meters} m radius to ${payload.type === "check_out" ? "check out" : "check in"}.`,
      );
    }
    let impossible = false;
    if (previous && previous.lat != null && previous.lng != null) {
      const meters = haversineMeters(payload.lat, payload.lng, previous.lat, previous.lng);
      const hours = (Date.now() - new Date(previous.actual_time).getTime()) / 3_600_000;
      impossible = isImpossibleTravel(meters, hours);
    }
    const spoofed = isLikelySpoofedGps({
      lat: payload.lat,
      lng: payload.lng,
      accuracy: payload.accuracy,
      mock: Boolean(payload.mock),
      speed: payload.speed,
      previous: history
        .filter((h): h is { lat: number; lng: number; accuracy_meters: number | null } => h.lat != null && h.lng != null)
        .map((h) => ({ lat: h.lat, lng: h.lng, accuracy: h.accuracy_meters })),
    });
    const flag = primaryFlag({
      status,
      accuracy: payload.accuracy,
      mock: Boolean(payload.mock) || spoofed,
      deviceMatched: true,
      offHours: isOffHours(),
      impossibleTravel: impossible,
    });

    const fixAt = payload.gpsFixAt ? new Date(payload.gpsFixAt).toISOString() : null;

    const inserted = await tx<{
      id: number;
      type: string;
      distance_meters: number;
      status: string;
      flagged: boolean;
      flag_reason: string | null;
      created_at: string;
    }>`
      insert into checkins (
        user_id, site_id, type, client_event_id, lat, lng, accuracy_meters, altitude_meters, speed_mps,
        distance_meters, status,
        device_id, device_matched, is_mock_location, is_off_hours, flagged, flag_reason,
        source, actual_time, gps_fix_at
      ) values (
        ${userId}, ${payload.siteId}, ${payload.type}, ${payload.clientEventId},
        ${payload.lat}, ${payload.lng}, ${payload.accuracy ?? null}, ${payload.altitude ?? null},
        ${payload.speed ?? null}, ${dist}, ${status},
        ${payload.deviceId}, ${true}, ${Boolean(payload.mock) || spoofed}, ${isOffHours()},
        ${flag !== null}, ${flag},
        ${"gps"}, now(), ${fixAt}
      )
      on conflict (user_id, client_event_id) do nothing
      returning id, type, distance_meters, status, flagged, flag_reason, actual_time::text as created_at`;

    const row = inserted[0];
    if (!row) {
      const committed = await replay(tx, userId, payload);
      if (!committed) throw new Error("UNCONFIRMED");
      return committed;
    }

    await tx`insert into activity_logs (user_id, kind, detail)
      values (${userId}, ${payload.type}, ${`${site.name} ${Math.round(dist)}m ${status}`})`;

    return {
      ...row,
      site_name: site.name,
      site_id: site.id,
      isCheckedIn: payload.type === "check_in",
      replayed: false,
    };
  });
}

export { STALE_SHIFT_HOURS };
