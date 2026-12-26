# Logical data model

This design describes relationships and invariants. Only the [current-state inventory](current-state.md) describes existing tables. Introduce storage when an independent lifecycle, many-to-many relationship or historical fact requires it.

## Identity and organizational structure

```mermaid
erDiagram
    USER ||--o{ MEMBERSHIP : authenticates
    ORGANIZATION ||--o{ MEMBERSHIP : admits
    MEMBERSHIP ||--o| PROFILE : has
    ORGANIZATION ||--o{ DEPARTMENT : contains
    ORGANIZATION ||--o{ TEAM : contains
    DEPARTMENT ||--o{ DEPARTMENT_MEMBER : includes
    MEMBERSHIP ||--o{ DEPARTMENT_MEMBER : joins
    TEAM ||--o{ TEAM_MEMBER : includes
    MEMBERSHIP ||--o{ TEAM_MEMBER : joins
    MEMBERSHIP ||--o{ SCOPED_GRANT : receives
    ORGANIZATION ||--o{ CUSTOMER : serves
    CUSTOMER ||--o{ CONTACT : has
    CUSTOMER ||--o{ SITE : uses
    PROJECT ||--o{ PROJECT_SITE : covers
    SITE ||--o{ PROJECT_SITE : hosts
```

The customer-to-site relationship is optional for internal locations. Every project belongs to an organization. The diagram shows the intended model after the identity transition.

| Concept | Proposed representation | Integrity rule |
| --- | --- | --- |
| Global identity | Preserve Better Auth user ID, accounts, hashes and sessions. | One credential lifecycle across memberships. Keep existing email aliases stable. |
| Membership | Stable membership ID, organization, identity, status and local username. Initially map one membership to each existing profile. | Unique organization and identity pair. Unique normalized username inside the organization. A username alone cannot select an organization. |
| Employee profile | Keep employment details, locale, device state and old profile keys during transition. Eventually key employment data by membership. | A suspended membership does not disable another employer's access. Existing user IDs remain available for historical attribution. |
| Department and team | Separate organization-owned units. Dated links to members, optional primary department, optional team sponsor. | Validate date intervals and prevent overlapping duplicate links. Permit cross-department teams. |
| Reporting | Dated manager-to-member relationships for direct reporting. Separate grants for supervising units. | Reject self-reference and cycles in the reporting chain. A reporting relationship alone grants no sensitive access. |
| Scoped authority | Start with named role definitions in code. Assign a role to a membership for the organization, department, team or project. | Validate scope ownership and expiry. Use typed references for actual scopes. Require both module access and resource permission. |
| Customer and contact | Organization-owned customer account with multiple contacts and sites. A contact can exist without login. Link verified portal identities through revocable grants. | An external identity receives only authorized customer resources. It has no employee attendance profile by default. |

Use the existing integer tenant ID as the organization key. Scope new parent references by tenant and ID. Retain globally unique legacy IDs where existing consumers require them. Before multiple employers are enabled, make every employee-dependent read and write resolve a membership. Never choose the first matching profile.

## Projects, locations and operational history

- **Site** remains the physical attendance location, with address, coordinates, radius and group. A project has independent customer, owner, status, phase, dates and approved scope. A project-to-site link permits multiple projects at one site and multiple sites per project. Use site groups for navigation. Add sublocations only when teams need a stable floor, zone or room identity.
- **Existing site metadata** remains readable. Map a site to a project only after an owner confirms the relationship. A client string is a matching hint. Keep unmatched sites and historical work accessible in the legacy site view.
- **Tasks and assignments** retain separate meanings. A task is work with a lifecycle. An assignment schedules a person. Add an optional project-site reference to new work and a task link to assignments when needed. Preserve assignment notes and task text. Keep the current single owner until shared execution requires additional participants.
- **Attendance** stays a worker and site event. A shift can span several projects. Record project time allocation separately where costing requires it. Preserve historical event time, proof, review decisions and reversals. Never recalculate pay from current team membership.
- **Site reports** keep the existing site, worker, day and version chain. Add project sections or links when one report covers multiple projects. Preserve the original JSON and photo. A future independent project report needs its own identity and revision rules.
- **BOQ** separates quotation lines with prices from actual quantities. Existing uniqueness by site, description and unit cannot distinguish repeated work across projects. Give new execution lines a project-site and stable source line. Keep legacy rows and revision checks until a verified allocation exists.
- **Expenses** retain the original claim, minor units, currency, receipt and decision. Add project allocations when needed. Validate that splits equal the approved amount. Keep operational cost reporting separate from payroll.

## Commercial and service records

```mermaid
flowchart LR
    Opportunity --> Survey
    Survey --> Proposal
    Proposal --> Quote["Approved quotation revision"]
    Quote --> Project
    Project --> Line["Execution line"]
    Line --> Purchase["Purchase line"]
    Purchase --> Movement["Receipt and transfer"]
    Movement --> Installation
    Installation --> Asset
    Asset --> Ticket["Service ticket"]
    Ticket --> Visit
    Visit --> Confirmation["Customer confirmation"]
```

- An opportunity records customer, contact, responsible employee and stage. Survey evidence informs a proposal. Store the approved quotation revision with currency, quantities, terms, approver and acceptance time. Enforce one conversion per accepted scope.
- A catalog model describes a product. A purchase records the supplier and agreed cost. Stock movements reference the source line and locations. Use an immutable movement history with compensating entries. A serialized asset has an independent lifecycle, installation provenance, current location and predecessor link.
- A ticket records incident, customer, site and optional asset. Visits carry technician, planned work and resolution. Link to published assignments and work orders where field execution applies. Store customer confirmation separately from internal closure.

## Shared records and configuration

Reuse the organization row for plan, status, brand and GPS policy. Begin with a server-side module catalog and organization overrides. Store an override only when a choice differs from the default. Audit changes and validate dependencies.

Keep the existing evidence and notification records. For general documents, store metadata, revision, content reference, uploader and authorization through the owning record. Introduce explicit customer publication grants. Keep structured decisions and comments tied to stable business records. Check visibility on attachment download and mention delivery.

For custom fields, define validated types and versioned definitions per module. Use structured values for optional attributes and dedicated columns for keys, amounts and approval state. A form response references its exact definition version. Preserve original answers when forms change. Search only authorized source records. Reuse the existing activity log for summaries and add structured audit details where decisions require reconstruction.
