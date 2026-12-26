# Architecture decisions

These are proposed defaults for product review. The [current state](current-state.md) documents the existing behavior. The [roadmap](migration-roadmap.md) identifies the first test and later release gates.

## Recommended choices

| Decision | Reason | Consequence |
| --- | --- | --- |
| Keep the modular monolith | Attendance, assignments, work orders and approvals already share transactions and a delivery stack. | Use domain-owned writes and explicit authorization. Keep the PWA, Vercel, Neon and local synthetic development. |
| Separate product, organization and customer | HiTechNour is the first operating organization. Its customers are accounts inside it. | Preserve organization IDs and existing slugs. Keep the provisional HTN Hub label in presentation only. Use neutral identifiers for future records. |
| Start with one employer per identity | Profile keys and global credential operations currently rely on this. | Support many teams and departments first. Require a separate identity cutover before multiple employers. |
| Use scoped grants | Managers need authority across selected units. A team assignment does not imply access to pay or location. | Check action, organization, scope, module and record state on the server. Keep executive reporting separate from administrative writes. |
| Separate projects from physical sites | One location can host concurrent contracts. Attendance needs a stable geofence. | Keep existing site IDs. Link projects to sites and allocate costs separately. |
| Preserve domain decisions | Attendance corrections, expense decisions and report revisions have different consequences. | Share approval routing and audit conventions while keeping validation in each domain. |
| Keep operational finance bounded | The business needs commitments, spend and project costs. | Use approved amounts and allocated costs. Leave accounting ledgers, retail POS and general ERP outside scope. |
| Use explicit external publication | Customer access can otherwise expose internal notes, employee data or prices. | Limit portal users to published resources and separately authorized service actions. |

## Product-owner input

| Decision to confirm | Proposed starting point | When needed |
| --- | --- | --- |
| Which departments and managers participate first? | Pilot Pre-sales and Installation with a shared senior and a manager with both scopes. Limit HR to the staffing request. Confirm the directory and reporting lines. | Workforce pilot |
| What can the CEO, managers and HR see? | CEO sees organization-wide aggregates. HR receives named payroll access. Limit live location and export permissions separately. Decide whether workers retain tenant-wide map visibility and blocker resolution. | Before delegated access |
| Who approves expenses, reports and quotations? | Separate operational review from financial approval. Define thresholds, escalation, delegation and self-approval rules. | Before the first approval handoff |
| How should concurrent projects share a site? | Keep one daily site report with project sections. Allocate hours and costs explicitly. Decide how shared work and unallocated costs appear. | Before project attribution |
| When is a customer commitment binding? | Require named approval of a frozen quote revision and explicit acceptance of commissioning evidence. Define change-order authority. | Before converting opportunities |
| How should people sign in across organizations? | Keep existing credentials. Resolve local usernames with a verified organization context. Decide whether multi-employer access is needed for the first commercial customer. | Before onboarding |
| Which modules are sold together? | Start with field operations, workforce and reporting. Decide which dependencies and historical read access survive cancellation. | Before commercial activation |
| Who controls branding, recovery and support? | Organization owner approves domains, logos and recipients. Platform support uses time-limited access. Decide the public product name and fallback brand separately. | Before public signup |
| Which records can customers see and how long are they retained? | Publish only approved documents and service summaries. Agree on retention for evidence, GPS, audit and unresolved local attempts. | Before portal access or new retention rules |

## Pilot and knowledge requirements

The [planning addendum](pilot-and-knowledge.md) defines the contract review handoff, access limits and the future permission-aware knowledge base. Equipment manuals, technical incidents and multilingual retrieval-augmented assistance follow the separate account-lifecycle work.

## Existing product identity to revisit

[Login](../../src/components/login-screen.tsx) and [account creation](../../src/lib/server/people.ts) map short names to a HiTechNour-specific email suffix. The [daily digest](../../src/lib/daily-report-core.ts) includes HiTechNour display text. [Tenant configuration](../../src/routes/api/v1/tenant/config.ts) has an original-company fallback. Preserve existing credentials and organization references. Use an organization-aware lookup for new usernames, organization-specific notification templates and a neutral public fallback once the commercial brand is chosen.
