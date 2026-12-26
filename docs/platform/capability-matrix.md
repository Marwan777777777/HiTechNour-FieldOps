# Capability matrix

**Implemented** means a wired path exists for the stated scope. **Partially implemented** means an existing path covers part of the capability. **Missing** means no corresponding workflow was found. **Requires further verification** marks runtime or environment dependencies. See [current state](current-state.md) for the schema and security review.

## Operating capabilities

| Capability | Status | Current scope and limit | Evidence |
| --- | --- | --- | --- |
| Authentication | Implemented | Credential login, session verification, account management and protected handlers. | [Auth](../../src/lib/auth/server.ts) · [Middleware](../../src/lib/auth/middleware.ts) |
| Organization and employee directory | Partially implemented | One organization per profile, title, locale, contact, active state and skills. No organizational chart. | [Tenant](../../src/lib/server/tenant.ts) · [People](../../src/lib/server/people.ts) |
| Tenant isolation | Partially implemented | Scoped reads and writes, composite references and target guards. Several paths assume one profile per identity. | [Access](../../src/lib/server/access.ts) · [0017](../../migrations/0017_tenant_integrity.sql) |
| Roles | Partially implemented | Admin and employee with ownership and assignment checks. No delegated scopes or executive role. | [Guard](../../src/lib/server/admin-guard.ts) · [Operations](../../src/lib/server/operations.ts) |
| Device binding | Implemented | Mobile gate, approved and pending device state, signature checks, PIN and biometric paths. Admin exemption. | [Device](../../src/lib/server/device.ts) · [Gate](../../src/lib/server/device-gate.ts) · [UI](../../src/components/biometric-gate.tsx) |
| Sites and projects | Partially implemented | Geofence and group, one set of project attributes per site. No independent project lifecycle. | [Admin](../../src/lib/server/admin.ts) · [0018](../../migrations/0018_site_operations.sql) |
| Assignments and scheduling | Implemented | Dated assignments, notes, drafts, publishing and site coverage. Assignment task is text. | [Schedule](../../src/lib/server/schedule.ts) · [Planner](../../src/components/admin-schedule.tsx) |
| Attendance and corrections | Implemented | GPS, review, manual events, reversals, audit, history, hours and exports. | [Engine](../../src/lib/server/checkin-engine.ts) · [Admin](../../src/lib/server/admin.ts) · [Excel](../../src/lib/server/attendance-excel.ts) |
| Tasks and work orders | Implemented | Site work orders with one assignee, status, priority, completion and photos. | [Workspace](../../src/components/operations.tsx) · [Worker tasks](../../src/components/worker/task-space.tsx) |
| Reports | Implemented | Field issues, versioned daily site reports, review and print. Separate attendance digest. | [Field](../../src/lib/server/field.ts) · [Operations](../../src/lib/server/operations.ts) · [Digest](../../src/lib/server/daily-report.ts) |
| Expenses | Implemented | EGP claims, receipts, review notes, decisions and totals. | [Operations](../../src/lib/server/operations.ts) · [0015](../../migrations/0015_field_execution.sql) |
| Equipment and stock | Partially implemented | Ordered, delivered, installed and tested BOQ quantities. No SKU, warehouse ledger, serial or service history. | [0018](../../migrations/0018_site_operations.sql) |
| Files and evidence | Partially implemented | Inline report photos and validated evidence images. No general document library or publication grants. | [Evidence](../../src/lib/server/evidence.ts) · [Image validation](../../src/lib/evidence-core.ts) |
| Notifications | Partially implemented | In-app alerts, announcements, surveys and push subscriptions. No record conversations or mentions. | [Alerts](../../src/components/alerts-bell.tsx) · [Comms](../../src/lib/server/comms.ts) · [Push](../../src/lib/server/push.ts) |
| Audit history | Partially implemented | Activity text, manual attendance audit and review metadata. No universal structured change history. | [0011](../../migrations/0011_attendance_reliability_and_manual.sql) · [0017](../../migrations/0017_tenant_integrity.sql) |
| Offline recovery | Partially implemented | Attendance and review queue, receipt reconciliation and recovery shell. Other forms need connectivity. | [Queue](../../src/lib/offline-queue.ts) · [Hook](../../src/lib/use-attendance-queue.ts) · [Service worker](../../public/sw.js) |
| Shared UI and backend | Implemented | React Query, role shells, shared controls, theme tokens, English and Arabic, server functions and SQL adapter. | [Shell](../../src/components/field-app.tsx) · [Styles](../../src/styles.css) · [Locale](../../src/lib/i18n.ts) · [SQL](../../src/lib/db.ts) |
| Branding and onboarding | Partially implemented | Public branding, tenant configuration and internal provisioning. No commercial invitation or entitlement workflow. | [Config](../../src/routes/api/v1/tenant/config.ts) · [Provisioning](../../src/lib/server/provision.server.ts) |
| Deployment behavior | Requires further verification | Hosted auth mode, domains, delivery, device storage and physical GPS quality. | [Verification](../phase0-verification.md) · [Worker checks](../worker-reliability.md) |

## Product coverage

| Product area | Status | First useful extension |
| --- | --- | --- |
| 1. Personal workspace and productivity | Partially implemented | Combine assigned work, pending approvals and reminders. |
| 2. Projects and tasks | Partially implemented | Introduce project identity and link site work orders. |
| 3. Sales and CRM | Missing | Customer, contact and opportunity with a named owner. |
| 4. Pre-sales, engineering, BOQ and quotations | Partially implemented | Connect a site survey to a versioned proposal and quotation. |
| 5. Field operations | Implemented | Retain attendance, work, reporting and expense paths. |
| 6. Maintenance and service | Missing | Service ticket with technician assignment and closure confirmation. |
| 7. Equipment and assets | Missing | Register installed units with serial, location and service history. |
| 8. Inventory, procurement and logistics | Partially implemented | Link purchases and deliveries to BOQ fulfillment and stock movements. |
| 9. HR and workforce | Partially implemented | Add department, team and manager relationships to scheduling and leave. |
| 10. Operational finance and costing | Partially implemented | Allocate approved expenses and committed costs to projects. |
| 11. Knowledge, manuals and training | Missing | Publish versioned manuals linked to product models. |
| 12. Communication and collaboration | Partially implemented | Add record comments and authorized mentions. |
| 13. Customer portals | Missing | Invite a contact to selected customer records. |
| 14. Forms, approvals and automation | Partially implemented | Reuse surveys and domain decisions. Add a versioned form for a repeatable handoff. |
| 15. Analytics and executive intelligence | Partially implemented | Extend attendance, site progress and expense summaries with scoped executive metrics. |
| 16. Platform administration and commercialization | Partially implemented | Controlled onboarding, entitlements, owner recovery and audited support. |

The [target architecture](target-architecture.md) traces five workflows. The [roadmap](migration-roadmap.md) limits the first release to the organization foundation.
