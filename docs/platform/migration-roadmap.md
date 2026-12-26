# Migration roadmap

This is a proposal for future implementation. The [current state](current-state.md) is the baseline. Keep the first release within one organization per identity. Each step has an independent acceptance check.

## 1. F01 — Workspace isolation

Extend the existing site operations test with a symmetric two-organization case. The current test covers one populated workspace, a foreign write, a foreign photo read and an empty foreign report list. Use the existing [handler harness](../../scripts/tenant-handlers.test.mjs) and [fixture](../../scripts/tenant-test-db.mjs). Give each tenant an admin, worker, published assignment, site and distinct report, task, expense and evidence. Exercise the actual workspace reads, writes and photo retrieval.

- Verify both roles see their expected records. Substitute foreign site, task, report, expense and photo IDs individually. Include an inactive worker and a suspended organization.
- Confirm denials leave rows, audit history and delivery attempts unchanged. Include one allowed update in each tenant and retain the stale revision check.
- Record the current intra-tenant visibility of blockers and live locations separately for owner review. A test failure becomes a focused fix before broader access changes.

This task needs no schema change. It establishes a baseline for the highest-value working screens before introducing new permissions.

### F01 local result

The [workspace test](../../scripts/tenant-handlers.test.mjs) passed all seven scenarios on Node 22.24.0. Atlas and Delta each had an administrator, worker, published assignment, site, BOQ line, task, blocker, submitted report, expense and evidence. Both roles saw only their own organization. Positive writes changed only the intended quantity and revision. Foreign site, worker, task, quantity, blocker, report, expense and photo references were rejected. Inactive workers and suspended organizations lost read and write access. Each denial preserved the fixture rows, audit entries, notifications and captured push calls.

Run the focused test with a clean environment.

```sh
node --experimental-strip-types --test --test-name-pattern=F01 scripts/tenant-handlers.test.mjs
```

The filter selects the temporary-table fixture. Other tests in the same file apply migrations to disposable databases. The F01 fixture uses in-memory PGlite, real middleware and workspace SQL, synthetic identity and mocked transport and push. It seeds audit attribution explicitly. It checks application authorization independently of production constraints and triggers. Browser sessions, infrastructure, the full migration-based suite and real delivery remain outside this run. Targeted ESLint passed. Runtime behavior was unchanged.

## F01.1 — Preserve employment and attendance records

Before expanding administrative access, separately address the permanent deletion and forced attendance removal paths, including pending signup rejection. Verify suspension and reinstatement preserve payroll, attribution, evidence and recoverable offline work. See the [pilot and knowledge addendum](pilot-and-knowledge.md) for the access and recovery requirements.

## 2. Required foundation for HiTechNour

**Additive.** Introduce departments, teams, multiple dated department and team memberships and reporting relationships using existing profile and tenant keys. Add explicit grants for the first delegated workflow. Start with a manager reading published assignments for authorized departments. Keep existing roles and behavior for legacy users. Pilot Pre-sales and Installation within the roughly 300-person organization. Test a worker in both departments and on multiple teams, and a manager supervising both departments. Limit HR to the staffing handoff after technical acceptance. An unrelated manager must see zero rows and counts.

**Backfill.** Import only owner-confirmed department and manager mappings. Keep unmatched employees visible to existing administrators. Preserve historical scopes across transfers. Never infer a department from a job title, site group or schedule. Reconcile roster counts and inspect overlapping dates before enabling delegated views.

**Rollback.** Disable delegated access and return to the existing screens. Keep the additive records for reconciliation. New grants must never silently expand legacy permissions.

## 3. Project identity and first cross-department handoff

**Additive.** Introduce customers, contacts, projects and project-site links. Add nullable project context to new assignments and tasks. Pilot one approved quotation revision becoming one project. Test a second project at the same site and duplicate approval delivery.

**Backfill.** Capture an owner-reviewed mapping from site metadata. Preserve source IDs, client text, photos, report versions and expense decisions. Leave ambiguous history unallocated. Reconcile site totals before and after every mapping. Keep the existing BOQ and report keys until project-specific semantics are agreed.

**Rollback.** Pause new conversions and return to legacy views. Preserve newly created project work and its links. If old screens cannot represent it safely, keep the compatible reader available and stop writes until reconciliation.

## 4. Commercial readiness

**Before onboarding another organization**, verify explicit tenant ownership for every writer, remove dependence on default tenant inserts after updating all writers, and test account recovery, tenant-specific username resolution, domain ownership and branding. Add an owner grant and server-enforced module controls. Confirm organization-specific recipients and templates. Exercise real local authentication and PostgreSQL concurrency with synthetic tenants. Require both role workflows in English and Arabic, including switch, logout, suspension and recovery.

**Breaking changes requiring separate cutover.** A global identity with multiple employers requires membership-specific profile, device, notification, attendance, leave, assignment and permission lookup. The existing profile key, user-only queries, trigger inference, session revocation, deletion and replay contracts assume one employer. Keep that restriction until the following steps pass.

1. Add stable membership IDs and backfill from verified profile ownership. Reconcile orphaned identities separately. Preserve auth IDs, password hashes and valid sessions where membership remains unambiguous.
2. Add compatible reads and transactional writes. Compare old and new results by tenant, user, site and day. Rehearse account switching, concurrent role changes and cache invalidation. Require explicit membership selection before ambiguous requests.
3. Update foreign keys, uniqueness, triggers and conflict targets together with all writers. Keep a compatibility path for older clients. Separate organization removal from global identity deletion and credential recovery.
4. Enable multiple memberships only after every consumer uses verified organization context. Retire old keys only after the rollback window and legacy queue reconciliation. Once one identity has two employers, reverting to the single-profile reader is unsafe.

**Can wait.** Detailed warehouse and asset records, service visits, customer portals, custom forms, automation and expanded analytics follow demonstrated workflows. No schema work for these is needed in the first release.

## Verification and recovery gates

| Area | Required evidence before a future rollout |
| --- | --- |
| Schema | Rehearse clean and populated upgrades, partial failure, retry and restore on isolated PostgreSQL. Compare counts, parent ownership, missing links, unique keys, indexes and lock duration. Preserve unmatched audit rows for review. |
| Existing identities | Verify old credentials, sessions, PIN and approved and pending devices. Exercise deactivation, reset, owner recovery and last-admin races. Do not reassign an identity based solely on a username or email match. |
| Attendance and payroll | Compare event sequence, actual time, Cairo day, GPS flags, manual audit, reversals, leave, rejected boundaries, capped hours and CSV and Excel outputs. Test stale shifts and reassignment. Preserve the existing [engine](../../src/lib/server/checkin-engine.ts) and [attendance calculations](../../src/lib/server/attendance.ts). |
| Offline | Replay a signed pending punch and review from an older client using the original tenant, user and event ID. Simulate lost response, two tabs, expired session, reassignment and a different account. Require one durable result and a matching receipt. Never clear, rewrite or reattribute pending work on upgrade. |
| Reports and expenses | Compare version chains, JSON snapshots, evidence hashes, receipt links, minor-unit totals and approval states. Verify one tenant's digest never reaches another recipient. Use delivery stubs. |
| PWA | Verify worker and admin flows, English and Arabic RTL, device approval, scoped caches and recovery after update on Android Chrome and iOS Safari. Preserve old clients until pending work is safe. |

Future SQL should use a new ordered top-level file. [Build](../../package.json) invokes [migrations](../../scripts/migrate.mjs) and commits files individually. Review the release order, writer compatibility and restore plan before any deployment. A code rollback leaves committed schema and business data in place. Rehearse restoration with post-snapshot writes reconciled. Prefer a compatible forward fix when rollback would lose history.
