import { createMiddleware } from "@tanstack/react-start";

/**
 * Auth middleware for server functions — the standard way to get the caller's
 * verified user id. When deployed the session cookie is same-origin and rides
 * along automatically. In the live preview the client also forwards the bearer
 * token (partitioned cookies) via the `.client` hook below — call sites do not
 * thread it themselves.
 *
 *   import { createServerFn } from "@tanstack/react-start";
 *   import { getSql } from "@/lib/db";
 *   import { authMiddleware } from "@/lib/auth/middleware";
 *
 *   export const listTodos = createServerFn({ method: "GET" })
 *     .middleware([authMiddleware])
 *     .handler(async ({ context }) => {
 *       const sql = await getSql();
 *       return sql`select * from todos where user_id = ${context.userId}`;
 *     });
 *
 * Signed out with auth on (live preview included) -> throws `UnauthorizedError`
 * (see `verify.server.ts`). With auth disabled (`VITE_AUTH_ENABLED=false`, the
 * shipped default) it resolves the shared dev user — but throws instead when a
 * `DATABASE_URL` is also set, so an app without sign-in must not use this at
 * all. On the auth-on path, use it on every server function that touches
 * per-user data and scope every query by `context.userId`.
 */
function buildMiddleware() {
  return createMiddleware({ type: "function" })
    .client(async ({ next }) => {
      // Live preview (partitioned iframe): the session rides a bearer token, not a
      // cookie, so forward it to the server. Null when deployed (cookie auth), so
      // this is a no-op there.
      const { getBearerToken } = await import("./client");
      return next({ sendContext: { bearerToken: getBearerToken() ?? undefined } });
    })
    .server(async ({ next, context }) => {
      // ONLY import `*.server` modules here. This file is dual client/server
      // (bearer hook on the client). A plain `./isolation` path was renamed to
      // `isolation.server.ts` — keep this import in sync so image `tsc` resolves
      // it, and so Vite does not ship `@tanstack/react-start/server` to the browser.
      const { assertSameSiteRequest } = await import("./isolation.server");
      const { requireUserId } = await import("./verify.server");
      // Reject scripted cross-site/sibling requests before touching per-user data.
      assertSameSiteRequest();
      const userId = await requireUserId(context.bearerToken);

      return next({ context: { userId } });
    });
}

/**
 * Session-only check (no profile lookup). Use ONLY for `bootstrap`, password
 * change, the post-login device gate, and any function that must run before a
 * profile exists.
 */
export const sessionMiddleware = buildMiddleware();

/**
 * Default for every server function: valid session AND an existing, active
 * profile. Removed or deactivated accounts get `UnauthorizedError`.
 */
export const authMiddleware = createMiddleware({ type: "function" })
  .middleware([sessionMiddleware])
  .server(async ({ next, context }) => {
    const { getSql } = await import("@/lib/db");
    const { requireActor, TenantError } = await import("../server/tenant");
    const { UnauthorizedError } = await import("./verify.server");
    const actor = await requireActor(await getSql(), context.userId).catch((err) => {
      if (err instanceof TenantError && err.code === "PASSWORD_CHANGE_REQUIRED") {
        throw new Error("PASSWORD_CHANGE_REQUIRED");
      }
      if (err instanceof TenantError) throw new UnauthorizedError();
      throw err;
    });
    return next({ context: { userId: actor.userId, tenantId: actor.tenantId } });
  });
