# FieldOps Phase 0 review

Baseline `4ac4cfe` · local branch `codex/phase-0-discovery` · discovery only

**Keep the existing application and hold second-company onboarding.** Both roles already support substantial field operations. Tenant enforcement varies by query, daily delivery is global, and offline saves can disappear. Fix these risks before making commercial isolation or offline reliability commitments. No incident, actual production population or deployed configuration was investigated.

## Review map

- [Product, feature inventory and design criteria](phase0-product.md) covers both roles, missing workflows, localization, visual hierarchy and accessibility.
- [Data architecture and business rules](phase0-data.md) maps schema, session boundaries, payroll, evidence, expenses and release blockers to source files.
- [PWA assessment](phase0-pwa.md) covers installation through recovery and the device acceptance matrix.
- [Local verification and progress](phase0-verification.md) records executed checks, environment, tools and file inventory.

The [original plan](saas-overhaul-plan.md) describes intent. Its Step 1 completion label cannot establish tenant safety. Its assurance about all cross-company writes exceeds the coverage of selected triggers. The [GPS comparison](gps-pwa-vs-native-android.md) remains useful background. Use current code for thresholds. Preserve manual provenance and test the documented 08:00 in, 12:00 rejected out, 17:00 out example against all totals and exports before changing payroll. The expected four hours are a legacy requirement to confirm.

## How a field action travels

1. React 19 and TanStack Start use file routes. `src/routes/__root.tsx` supplies the document shell. `index.tsx` chooses login or FieldApp from session state. FieldApp resolves profile, device and role before the employee or administrator journey. The administrator can also enter employee workflows.
2. Query and mutation state coordinates views. Employee location acquisition feeds advisory and punch planning helpers. The browser signs an event and calls the field server function. The server enforces business rules against PostgreSQL. Browser storage and the service worker have separate responsibilities. Neither is a second payroll ledger.
3. TanStack server functions and HTTP routes share server modules but differ in guards. Follow both paths through authorization and SQL. Separate endpoints cover auth, tenant branding, live map, evidence and cron. Server-side reports, spreadsheets, SMTP and web push are additional data boundaries.
4. Vite 8, Tailwind 4, Radix primitives, Lucide, Leaflet and ExcelJS support the existing app. Nitro targets Vercel. Node 22.x is the project runtime. PGlite supports disposable local data. Keep the existing stack and lockfile until there is a measured reason to change them.

## Priorities and proposed sequence

| Phase | Work and rationale | Exit evidence |
| --- | --- | --- |
| 0 · current | Source baseline and safe verification. Preserve both interfaces and the historical documents. | Review the findings and unresolved policies below. |
| 1 · P0 | Establish isolated, auth-enabled fixtures. Close account, status, read, write, bulk action, export and notification gaps. Partition daily delivery. Replace global first-admin onboarding with controlled provisioning. | Negative and positive tests at each boundary, two independent report deliveries to a local sink, verified upgrade and restore rehearsal. |
| 2 · P0 | Prevent silent offline loss, cross-account replay and ambiguous confirmation. Define delayed event policy and recover interrupted submissions and updates. | A ledger of attempted IDs reconciles every accepted, pending and rejected event through reconnect, restart, expiry and account switching. Check both real mobile platforms. |
| 3 · P1 | Capture existing journeys. Introduce shared accessible tokens, language and branding contracts. Redesign employee attendance and admin exception handling in small slices, then remaining workflows. | Role parity, keyboard and screen reader checks, English and Arabic screenshots, both themes and measured performance. |
| 4 · P1 | Wire selected task, evidence and expense lifecycles. Specify permissions, retention, receipts and approval history. Evaluate signed reports and breaks separately. | End-to-end synthetic submission, review, correction, retry and export with organization-specific audit records. |
| 5 · commercial pilot | Define entitlements, contract or billing process, suspension, support access, tenant export and offboarding. Rehearse recovery and set service targets. | Owner approves launch scope, operations and costs. Deployment remains a separate decision. |

Maintainability work should follow tested boundaries. Start by separating admin data access and permissions from the large `admin.ts` module. Extract one workflow at a time from `admin-app.tsx` and `worker-app.tsx` after characterization tests. Compare shared attendance calculations before consolidating them. Inventory deprecated transitive dependencies separately from functional changes.

## Hosting and mobile decisions

Keep Vercel and Neon. This is the owner's direction and matches the Nitro preset and PostgreSQL adapter. Repository settings describe intended behavior only. No hosting account was queried.

| Area | Recommendation and evidence needed |
| --- | --- |
| Builds and environments | Keep local, preview and production credentials separate. Inspect the build plus migration coupling before authorizing previews. Future work should separate migration approval from artifact compilation and verify backward compatibility with old workers. |
| Scheduling | `vercel.json` schedules daily-report at `0 16 * * *`. The route checks a bearer secret and Cairo hour. Rehearse seasonal time changes, missed runs, concurrent calls and partial mail failure. Use durable per-company claims and recorded retry outcomes before adding more scheduled jobs. |
| Photos | Measure PostgreSQL data URL growth, backup size, upload limits and retrieval latency. Evaluate private object storage only if justified. Require authorized access, retention, deletion, integrity metadata and orphan cleanup. No storage move is proposed now. |
| Domains | Start with verified tenant-host mappings and distinct test hosts. Confirm ownership, certificate handling, cookie scope, fallback branding, install identity and cache separation before custom subdomains. |
| Operations | Track sanitized request failures, replay age, duplicate decisions, upload failures and report completion per organization. Exclude photo bodies, exact coordinates, credentials and personal details. Obtain backup coverage, recovery point and recovery time targets and prove a restore into an isolated environment. |
| Costs | Model active workers × punches and images per workday, average image bytes × retention, peak concurrent starts, database compute, storage, transfer, jobs, mail, monitoring and support. Price against approved plans before pilot. No usage or price assumptions were verified. |

Heroku is deferred. A future feasibility study would need a server runtime in place of the Vercel preset, process and scheduler definitions, equivalent custom domains, secrets, database connectivity, backup and monitoring controls. Compare total recurring costs after credits, including worker time and storage. No alternate configuration is needed today.

Android delivery stays in Chrome as a PWA with iOS Safari tested alongside it. Prioritize foreground location, explicit permission recovery, camera return, battery measurements and reliable local work. Assess device binding and storage loss before promising shared-device use. Only revisit a wrapper or native Android if measured requirements such as background tracking or managed distribution justify plugin maintenance, native permissions, protected key storage, signing, privacy disclosures and Play release testing. No Android Studio or store project is in scope.

## Decisions for owner review

1. Should a delayed punch use receipt time, or enter a review process for an earlier effective time? Recommend keeping receipt time immutable and requiring an audited adjustment for disputed pay.
2. Are phones shared, and how long should unsent location and photo evidence survive logout, account revocation or device loss? Require same-account recovery pending policy.
3. Which pilot roles may provision organizations, approve corrections and reimburse expenses? Confirm business timezone, report recipients and branding/domain requirements per company.
4. Which pilot features are contractual? Prioritize attendance and report integrity before optional breaks, signatures and advanced maps. Confirm retention, recovery targets and monthly cost ceiling before sizing services.
