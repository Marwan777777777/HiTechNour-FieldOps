# Phase 0 · Data, authorization and operational rules

Static review of commit `4ac4cfe`. Paths below are relative to the repository, with server module names relative to `src/lib/server/`. No live schema, deployed settings, tenant population or actual disclosure was verified.

**Hold onboarding of a second organization.** The schema supports multiple organizations. Several application paths still assume that every employee belongs to one company. The highest impact is account administration, followed by personnel records, attendance and report delivery.

## Request and trust boundaries

1. TanStack Start server functions use `src/lib/auth/middleware.ts`. It checks request origin and calls `verify.server.ts` to resolve a Better Auth session from cookies or the preview bearer path. Auth-disabled development uses a shared identity and rejects a configured database URL. Use auth-enabled synthetic users for authorization tests.
2. Session-only bootstrap in `field.ts` creates the first admin when the **entire** profile table is empty. Otherwise it removes an orphaned auth user and rejects missing membership. Inactive users remain inactive. Admins are exempt from employee device binding. This bootstrap is unsuitable for provisioning an additional organization. Test concurrent first sign-ins on a disposable database.
3. Default middleware checks profile activity. `admin-guard.ts` additionally checks admin role and rejects suspended or cancelled organizations. `tenant.ts` provides `requireActor` for active membership and organization checks, used via `http.ts`. Each resource query still needs its own scope.
4. Branding resolves by signed-in tenant, explicit slug, custom host and finally tenant 1, skipping cancelled organizations. This lookup supplies display settings only. Review whether public config needs plan and status, and define domain verification and canonical host uniqueness before offering custom domains.

## Release blockers and regression gates

| Priority | Source observation | Required outcome before expansion |
| --- | --- | --- |
| P0 | `people.ts` creates workers in the admin's tenant, but password reset and role changes target a user ID without establishing same-tenant membership. The last-admin count is global. | Verify the target inside the same transaction as each change, including credentials, sessions and audit writes. Preserve an active admin per organization under concurrent changes. |
| P0 | `admin.ts` scopes site listing, but overview, worker lists, detail, CSV, device reset, activation, logout and deletion have global or ID-only paths. Forced deletion explicitly removes punch history and relies on cascades. | Enforce organization and permitted target role throughout reads and writes, including counts, joined records and exports. Define archival, retention and recovery rules before destructive actions. |
| P0 | `comms.ts` scopes announcements but active surveys and answers lack equivalent ownership checks. Creating a survey omits tenant ID, invoking the tenant 1 default. `schedule.ts` and leave administration in `leave.ts` also lack explicit tenant filters. | Check both ends of relationships and every operation, including bulk edits, publish, notification fan-out and export. Denied operations must generate no business side effects. |
| P0 | `daily-report.ts` selects all active employees, punches and approved leave for a Cairo date. Recipients come from a process-wide setting. `0010_daily_report.sql` records delivery by date alone. Cron authentication controls the caller only. | Partition source data, recipients, retries and delivery claim by organization and local business date. Verify two independent reports and retries with a local mail sink. |
| P0 | `authMiddleware` alone does not check organization status. `field.ts` home and `checkin-engine.ts` activity checks differ from `requireActor`. | Apply a consistent membership policy to server functions and HTTP handlers. With an existing session, suspension must stop reads, new submissions and offline replay. |
| P1 | `admin.ts` and `people.ts` increment token version and delete sessions. No matching token-version comparison was found in the session resolver. | Test actual revocation across tabs and offline reconnect. Verify Better Auth session invalidation independently of the counter. |

## Storage and migration model

- `src/lib/db.ts` selects PostgreSQL via `pg` for a nonblank database URL and an in-memory PGlite instance otherwise. Both support transaction callbacks. The fallback is server process storage, separate from browser offline data.
- `scripts/migration-plan.mjs` orders top-level SQL files by basename and skips names in `_migrations`. The nested auth copy is excluded. The deploy runner and PGlite apply pending files transactionally per file. A late error can leave earlier files committed. No checksum-based drift detection or explicit runner-wide serialization was evident in `scripts/migrate.mjs`. Add new migrations instead of editing applied files.
- `package.json` chains migration after the production build. The runner skips when its database URL is absent. Keep builds and migrations disabled during discovery. For future rehearsal, isolate process and file-based configuration, exclude production credentials and outbound services, and prove the selected database is disposable before applying SQL. Use fresh PGlite for fast tests and local PostgreSQL for concurrent transactions and upgrade rehearsal.

| Top-level migrations | Data and invariants |
| --- | --- |
| 0001–0005 | Better Auth records, profiles, sites, checkins, assignments, activity logs, skills, reports, surveys, announcements, notifications, leave, login attempts and push subscriptions. |
| 0006–0013 | Trust and PIN fields, site groups, rest classification, report delivery log, attendance requests, manual audit, reversals and assignment planning. |
| 0014 | One organization per profile. Legacy rows backfill to organization 1. Profiles, sites, groups, announcements and surveys retain default 1. Selected user-owned inserts derive tenant from profile. Site triggers compare tenant on insert and relevant updates. |
| 0015 | Tasks check site and assignee tenant. Photo evidence and expenses use profile and site triggers. Single-column references to tasks, reports and receipts do not independently prove tenant equality. |

No row-level security policies were found in these migrations. Insert triggers cannot scope reads or guarantee consistency after ownership changes. Keep membership changes controlled, scope child records through verified parents and evaluate composite foreign keys or database policies in a separate design review. Include pooled connection reuse in any policy tests.

## Business behavior to preserve

- **Attendance.** `checkin-engine.ts` checks account and device, serializes on the worker profile, checks approved leave and handles retries by user and client event ID. Published assignments for the current Cairo day restrict check-in. With none, any active site in the organization is eligible. Checkout permits another active site. Validate offline submissions spanning midnight and reassignment because the assignment lookup uses the current day.
- **GPS and exceptions.** Server distance and accuracy checks use organization policy, defaulting to 150 m in migration 0014. Poor accuracy and outside-site cases have distinct review and refusal paths. Preserve flags, device readings, actual time, receipt time, manual reasons and reversals through exports. Compare `attendance.ts` dashboard calculations with `daily-report.ts` and `attendance-days.ts` before standardizing totals.
- **Field work.** Assignment task text is separate from the 0015 task lifecycle (open, in progress, blocked, done, cancelled). `evidence.ts` verifies image digest and checks tenant plus task assignee or report author for non-admins. Photo data URLs are stored in PostgreSQL with device metadata and server receipt time. Hash uniqueness applies per task or report. A digest alone cannot establish capture provenance.
- **Expenses.** The database constrains amounts to 1–100,000,000 minor units, defaults currency to EGP and allows submitted, approved, rejected and reimbursed states. A user/event pair is unique. These constraints do not specify legal transitions. No complete expense processing or standalone task management service was identified under the reviewed server modules. Confirm intended approval roles and receipt policy.

## Verification plan

Start with `scripts/multi-tenancy.test.mjs` for migration, trigger, actor, branding and live-map coverage. These checks do not establish authorization across all server functions. Extend the suite with two synthetic organizations, overlapping dates, distinct workers and admins, and a suspended organization. Exercise each row above through the application boundary. Assert exact allowed records, unchanged protected rows, no foreign identifiers in responses, and no unintended email or push deliveries. Repeat with role changes and expired sessions. Rehearse both a fresh schema and a populated synthetic pre-0014 upgrade, checking counts, tenant defaults, referential integrity, rerun behavior and recovery after an interrupted migration.
