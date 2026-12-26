# Phase 1 · Tenant isolation, authorization and database safety

Local changes based on `4ac4cfe`, following [Phase 0](phase0.md). No production access or deployment. **Keep commercial onboarding on hold** pending independent PostgreSQL and authentication integration checks, approved provisioning and reporting settings, and the offline recovery work in Phase 2.

## Authority and boundaries

- `src/lib/auth/middleware.ts` resolves the session on the server and derives organization membership with `requireActor`. Active and trial companies can work. Missing, inactive, suspended and cancelled memberships fail closed. Session-only bootstrap rechecks membership before device changes or home data. A slug, host or submitted tenant ID cannot grant access.
- The administrator guard still checks role. `src/lib/server/access.ts` adds target and site checks. Role, password, session revocation, activation and deletion use the same organization lock and recheck the caller within the transaction. Self-demotion, self-deactivation and self-deletion remain blocked. Account creation writes auth identity, credential, profile and activity together. The global Better Auth identity namespace still requires unique email addresses.
- `admin.ts`, `people.ts`, `attendance.ts`, `attendance-excel.ts`, `today-punches.ts`, `field.ts`, `schedule.ts`, `leave.ts` and `comms.ts` constrain lists, totals, schedules, surveys, replies, approvals, workforce skills, exports and manual attendance to the caller's organization. The fixed skill vocabulary is shared. Personal lookups may use the globally unique profile ID. Profile responses explicitly select display and device state fields to exclude PIN hashes. No visual or payroll policy changes were intended.
- `checkin-engine.ts` rechecks organization and account state when locking a worker. `attendance-request.ts` limits replay lookups to the submitter. `evidence.ts` scopes duplicate lookup by organization. `notify.ts` and `push.ts` filter active recipients in SQL. A different account claiming the same endpoint must present matching subscription keys. Actual device logout and pending offline work still need Phase 2 testing.
- `src/routes/api/v1/tenant/config.ts` returns branding without subscription tier or account status. Confirm external dependencies on those removed response fields before rollout. The authenticated API and server functions share membership rules.

## Provisioning and reporting decisions

Automatic first-login admin setup remains available only for an empty embedded development instance. A PostgreSQL login without a profile no longer claims admin or deletes the identity. Existing provisioned memberships continue to work. For a new company, `provision.server.ts` supplies an internal transaction primitive that binds a verified, unassigned Better Auth identity to a new trial organization. It has no web endpoint. An operator must independently approve the identity and company. No operator UI, public signup or migration of existing identities is included. Recovery of an empty existing organization requires a separate operator procedure.

`daily-report.ts` and the cron route retain the existing Cairo schedule and shared mail transport. Only tenant 1 uses `REPORT_RECIPIENTS`. Other companies opt in through `REPORT_RECIPIENTS_<numeric ID>`, with no recipient fallback. Normal runs process eligible companies independently. Dry previews and forced resends default to tenant 1 unless an explicit positive tenant ID is supplied. Missing secondary lists are skipped for normal runs. A targeted missing list fails. The cron secret remains an operator-level credential. No real recipients or credentials were configured.

Claims are per organization and date. Retries skip successful claims. An attempt identifier prevents stale completions from replacing a newer claim. Forced resends intentionally bypass deduplication. SMTP acceptance followed by a crash can still duplicate a delivery. Confirm recipient ownership, execution time with many companies, shared transport, default branding and retention before onboarding.

## Database change review

1. `0016_daily_report_tenants.sql` assigns historical delivery claims to organization 1 and changes the primary key to organization plus date. Confirm the one-company history assumption before any future rollout.
2. `0017_tenant_integrity.sql` adds composite parent keys and foreign keys for tenant ownership, site groups, tasks, reports, expenses, receipts, survey answers and audited attendance. It blocks ordinary tenant reassignment and partitions attendance request IDs by company. The activity backfill uses existing profiles. Unmatched historical audit records stay stored with null tenant and are excluded from tenant views. Resolve them only with ownership evidence.
3. Existing invalid relationships can stop the migration. Do not auto-correct or discard rows. Review ownership, unmatched audit entries, index space, backfill costs and lock duration on an authorized isolated copy with synthetic data. These changes enforce relational consistency. Read authorization still depends on application queries. No PostgreSQL row-level security was introduced.
4. Each file commits separately. Old report and request writers use incompatible conflict targets. A future release needs coordinated writer cutover or a staged compatibility migration, a tested restore point and an explicit rollback strategy. Reverting application code alone is unsafe. The existing production build still runs migrations. Never use it as a local check.

## Regression evidence

`package.json` includes the two new suites in test:app. The legacy attendance reliability test uses the new tenant-plus-event conflict target. The handler harness transpiles the repository's TypeScript and runs the real handlers and middleware with an in-memory SQL adapter. Session resolution, same-site transport, password hashing and external delivery are substituted. The tests do not validate the actual TanStack transport, browser cookies, passwords, SMTP or push provider.

| Local check | Observed outcome |
| --- | --- |
| Full test:app file lists | 96 JavaScript and 151 TypeScript tests passed, 247 total. No failures, cancellations or skips. Includes the two suites below. |
| scripts/tenant-handlers.test.mjs | Two companies with distinct workers and administrators. Scoped counts, roster, live map, schedule, CSV and decoded Excel cells. Denied mixed batches leave assignments unchanged. Foreign account actions fail. Local reset, deactivation and deletion succeed. Survey and leave decisions, identical event IDs across companies, audited approvals, reversal, suspension and separate delivery retries passed. |
| scripts/tenant-upgrade.test.mjs | Applied through 0013, inserted synthetic rows, upgraded through 0016, interrupted 0017 and retried. Repeated planner found no work. Restored the 0013 snapshot separately. Verified controlled provisioning and rejected cross-company owner, group, survey and evidence references. |
| Static checks | TypeScript passed. ESLint reported no errors and four existing UI/auth warnings. |

Local checks use Node 24.19.0 and the locked dependencies. Node test groups use `--test-isolation=none` due to sandbox spawn restrictions. Repeat with the project's Node 22 runtime and default isolation. The separate Phase 0 PWA metadata failures are outside test:app.

Before release, exercise concurrent last-admin changes, transaction rollback, connection reuse, existing auth sessions and revocation with an isolated PostgreSQL server and real local auth. Rehearse migration timing and recovery at representative scale. Repeat browser access and account-switch tests in both languages. No production, browser, device or external service validation was performed.
