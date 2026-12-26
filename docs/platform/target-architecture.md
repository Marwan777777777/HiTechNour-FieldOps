# Target architecture

Keep one TanStack Start application, one PostgreSQL database, the existing PWA and Vercel delivery. Organize the monolith around business responsibilities. HiTechNour starts as one organization with multiple departments. The commercial product can serve other organizations through the same application.

## Boundaries

```mermaid
flowchart TD
    UI["Worker, admin and future customer views"] --> Entry["Server functions and HTTP handlers"]
    Job["Scheduled jobs with explicit organization"] --> Entry
    Entry --> Actor["Verified identity and active membership"]
    Actor --> Policy["Module availability and scoped action checks"]
    Policy --> Work["Workforce and field operations"]
    Policy --> Sales["Customers, sales and engineering"]
    Policy --> Projects["Projects, tasks and costing"]
    Policy --> Service["Stock, assets and service"]
    Work --> DB[("PostgreSQL")]
    Sales --> DB
    Projects --> DB
    Service --> DB
    DB --> Views["Authorized summaries and search"]
    DB --> Delivery["Notifications and retryable handoffs"]
```

Keep the existing route contracts while extracting business commands from growing handlers such as [saveOperation](../../src/lib/server/operations.ts). Each domain owns its writes and validates its own transitions. An approval calls the owning domain's command within a transaction. A dashboard reads authorized projections. Start with SQL queries and existing transactions. Add durable delivery records when a handoff must survive a restart.

| Owner | Responsibility | Shared contract |
| --- | --- | --- |
| Platform operations | Organization lifecycle, plans, support and provisioning | Explicit operator authority, audited access and organization status |
| Organization administration | Membership, departments, teams, reporting lines, branding and enabled modules | Effective membership and scoped grants |
| Workforce and field | Scheduling, skills, leave, devices, attendance, daily reports and field issues | Published assignments and audited attendance facts |
| Sales and engineering | Customers, contacts, opportunities, surveys, proposals and quotation revisions | Approved commercial scope with a stable revision ID |
| Projects and costing | Project lifecycle, site work, blockers, BOQ progress, budgets and expenses | Project and site links, authorized commitments and actual costs |
| Supply and service | Catalog, purchasing, stock, installed assets, manuals, tickets and visits | Stock movements, asset identity and completed service records |

## Authorization and shared services

Resolve the signed-in identity and selected membership on the server. Check organization and membership status, module availability, action, scope and the resource's own rules. Reject missing or ambiguous scope. A route parameter, branding domain or submitted organization ID can suggest context. The verified membership establishes authority.

- **Employees** see personal work and authorized assignments. Team membership alone grants no payroll access. A manager can hold explicit grants for several departments and a project lead can supervise one project across teams.
- **Executives** receive organization-wide read access to approved metrics. Separate permissions cover personal pay, location detail and exports. Organization owners manage membership and settings. Platform operators use a distinct administrative path with time-limited, logged support access.
- **Customers** use a contact identity and explicit publication grants. Design separate read models for accepted quotations, service status and released documents. Exclude internal notes, staff locations, costs and approval history by default.
- **Module controls** combine plan eligibility and organization choice. Check dependencies and enforce the effective setting in commands, reads, exports, jobs and notifications. On disablement, preserve history and allow authorized settlement of open work. Specify how pending attendance is reconciled before disabling field access.
- **Collaboration** starts with the existing alerts, activity and evidence. Attach new comments to authorized records. Recheck mention recipients and linked files at delivery and read time. Use structured audit events for decisions, including actor, organization, target, time, outcome and reason.
- **Forms and automation** begin with a versioned form definition and validated response. Use a small set of named triggers and actions. Record the initiating actor, authority, source revision and deduplication key. Recheck authority at execution. Preserve existing domain approval rules.
- **Search and analytics** use scoped SQL with indexed filters and explicit metric definitions. Restrict counts, snippets and exports before aggregation. Define business day, currency and source status for each metric. Personal worklists combine authorized results without duplicating tasks.
- **Offline** retains the existing attendance protocol. Separate query caches, drafts and selections by organization and membership. Stop old requests on context change and ignore stale responses. Queue other commands only when their retry, conflict and revocation behavior is defined.

## Five workflows

### A. Opportunity to maintenance

Sales owns an opportunity for a customer and contact. Engineering schedules a site survey, captures requirements and versions the proposal and priced BOQ. Approval freezes the exact quotation revision. Create one project per accepted scope with a reference to that revision, even on a site with older projects. Procurement fulfills approved lines. Field teams use existing tasks, quantities, blockers and daily reports for installation and commissioning. Add test results and named customer acceptance against a release package. Accepted installed assets become eligible for maintenance. A later quote revision requires a change decision. A retry must reuse the original project.

### B. Employee to approval

An employee belongs to a department and two teams. A manager with both department grants publishes a dated assignment to a site and project. Today’s published assignments govern the current attendance path. Device, leave, GPS, replay and correction rules remain in the field domain. The worker submits a versioned daily report and an expense with a receipt. The report reviewer and cost approver may differ. Store the decision against the submitted version and preserve the original assignment context after a transfer. Current scheduling, attendance, reports and expenses support the middle of this flow. Memberships, project attribution and delegated approval are additions.

### C. Purchase to replacement

A product model supplies the catalog identity. A purchase line records quantity and agreed cost. Warehouse receipt and site delivery create traceable stock movements. Installation consumes the delivered unit and links its serial or asset tag to the project, location and commissioning evidence. Existing BOQ counters summarize execution progress. Add stock records and asset history before deriving quantities from movements. Maintenance references the installed asset. Replacement retires the old unit, links the successor and preserves both service histories.

### D. Incident to customer confirmation

A verified customer contact submits an incident for a permitted site or asset. Service creates a ticket, assigns a technician and links a visit to the existing schedule and work order where appropriate. The technician sees authorized equipment history and the correct manual revision. Record work, evidence and resolution. Publish a customer-safe summary for confirmation or reopening. Existing field issues and blockers can initiate a ticket. The service lifecycle, contact authorization, asset history and external confirmation require new records.

### E. Commercial onboarding

An operator validates the organization and owner, then calls the existing provisioning transaction for a verified, unassigned identity. Extend it with an explicit owner grant, initial module choices and an auditable invitation path. The owner establishes departments and teams, invites employees, delegates permissions and previews branding in both languages. Verify username uniqueness within the organization, domain ownership, report recipients and a working recovery route before activation. A failed or repeated invitation must leave one membership and no duplicate credentials.

The [data model](data-model.md) separates existing records from proposed relationships. [Decisions](decisions.md) lists owner choices that affect these flows.
