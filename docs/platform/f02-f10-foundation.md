# F02–F10 foundation

Local implementation on `codex/platform-architecture`. Existing F01.2 temporary passwords, F01.3 self-approval denials, and CEO read access stay in place. No production roster, reporting line or grant was imported. Personal names are not used in authorization.

The later product direction is a project-management platform that keeps field operations. This slice stops at the F02–F10 foundation. It does not add a Zoho, ClickUp, Asana or Monday feature set.

## Landed

| Phase | What landed | Done test |
| --- | --- | --- |
| F02 | Departments, teams, dated memberships, reporting lines, reversible archive, unmatched people remain visible to administrators | Worker in two departments and two teams; cycle rejected; archive preview and restore |
| F03 | Explicit grants. First delegated read is published assignments for authorized departments. CEO and admin keep company-wide reads. A reporting line alone grants nothing | Manager with both department grants sees the assignment; unrelated manager sees zero rows and counts |
| F04 | Dated approval delegations and last-admin protections already present. Named primary, fallback and recovery role are not seeded | Expired delegation stored; self-delegation rejected |
| F05 | Structured audit events, record comments, server-side module flags | Disabling projects blocks project reads; audit records the change |
| F06 | Customers, contacts, quotation revisions, projects, project-site links, nullable project context on assignments and tasks | Two projects share one site; duplicate quote conversion reuses the project |
| F07 | Username unique inside one organization. Login resolves the stored email from organization context. Existing tenant 1 `@hitechnour.local` credentials stay valid | Same username in two tenants maps to two emails |
| F08 | Desk navigation for departments, access, projects, contracts, knowledge and platform. CEO remains view-only. Workers can search knowledge from Me | Shell wiring; browser pass still unverified |
| F09 | Pre-sales records scope and submits. Installation accepts or returns issues. A changed scope reopens review. After acceptance, one staffing request goes to HR with dates, headcount, skills, site and access needs. HR stays a limited recipient. Retries reuse the current request. Requested staffing is not a confirmed assignment | HR sees staffing without prices; unrelated manager denied; search, export and notices omit commercial notes |
| F10 | Immutable manual revisions with source, page and firmware; incident records with work-order links; permission-filtered exact search for model numbers and error codes plus Arabic and English keywords. Unresolved incidents stay unresolved and are never treated as verified remedies. RAG deferred | Restricted, draft and superseded manuals omitted; grant revocation rechecked on open; foreign tenant search empty |

## Owner decisions recorded 26 December 2026

- Approvals and the independent reviewer are the admin account.
- Roles are chosen inside the application: CEO, manager, senior, and others as needed. Administrators can edit current users.
- The first project-management slice is tasks and boards. Other areas still matter.
- No extra grants were invented from these answers. Manager and senior are field roles. They do not receive company-wide desk access.

## Landed after F02–F10

- Administrators can create and edit `manager` and `senior` roles on current users.
- Promoting someone to `admin` or `ceo` creates a privilege request. A different admin account must approve it. The requester cannot approve their own request.
- Boards hold tasks in To do, In progress and Done. Site work orders stay on the existing task rows. Assigned workers can move their own board tasks. CEO can view boards and cannot create them.
- Manager and senior stay on the field attendance roster, daily report, payroll export, schedule and skills list. They still sign in on a phone and cannot open the company desk.

## Still unfinished

1. Which departments and managers participate first, and the confirmed reporting lines. The directory stays empty until an administrator enters units. Pre-sales and Installation are not seeded.
2. Confirmed HR handoff owners. The staffing grant exists; no person was assigned. Administrators still grant Pre-sales, Installation, status and HR access explicitly.
3. Concurrent projects sharing a site: schema allows it; costing and shared-report rules are unconfirmed.
4. Domain ownership proof and commercial onboarding of a second company.
5. Multi-employer identity.
6. Browser administration, hosted sessions and production data.
7. The remaining Zoho, ClickUp, Asana and Monday feature set beyond tasks and boards.

CEO company-wide reads remain as previously decided. Payroll, live location and sensitive exports stay on the existing desk reads for CEO. No new executive grant was invented.

## Rollback

Disable delegated grants and the new desk tabs. Keep additive tables for reconciliation. Legacy admin, employee and CEO attendance paths are unchanged.

## Verification

See the session report for typecheck, lint and serial PGlite results. Browser administration, hosted sessions, PostgreSQL concurrency and production data remain unverified.
