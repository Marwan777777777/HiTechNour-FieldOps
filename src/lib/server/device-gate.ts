import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { sessionMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { requireActor, TenantError } from "./tenant";
import { canSeeAll, type Role } from "./types";

const MOBILE_UA =
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Silk|Kindle/i;

export function isMobileUserAgent(ua: string): boolean {
  return MOBILE_UA.test(ua);
}

/** After a successful sign-in: admins may use a computer; workers must use a phone. */
export const enforceMobileLogin = createServerFn({ method: "POST" })
  .middleware([sessionMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    let role: Role;
    try {
      // Temporary-password sessions must reach the change form after sign-in.
      role = (await requireActor(sql, context.userId, { allowPasswordChange: true })).role;
    } catch (err) {
      if (err instanceof TenantError) throw new Error("Unauthorized");
      throw err;
    }
    if (canSeeAll(role)) return { ok: true as const, role };

    const ua = getRequest()?.headers.get("user-agent") ?? "";
    if (!isMobileUserAgent(ua)) {
      throw new Error("MOBILE_ONLY");
    }
    return { ok: true as const, role };
  });
