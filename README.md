# HiTechNour FieldOps

Field operations and business workflow platform · English and Arabic · mobile-first PWA

FieldOps is the internal operations platform for HiTechNour, a systems integration company with roughly 300 employees. It connects field engineers, installation, maintenance, pre-sales, project management, HR and company leadership. The long-term goal is an independently branded, multi-tenant commercial product for service and project-based businesses.

The product currently has a working field operations core and a growing business workflow foundation. HTN Hub is a provisional internal name. A neutral commercial brand, domain and native mobile strategy are future decisions.

## Start here

Use `main` as the authoritative integration branch. Read [AGENTS.md](AGENTS.md) and the [document index](INDEX.md) before changing behavior. Historical design concepts and architecture proposals describe intent; check the current source and migrations for actual behavior.

Reviewed baseline: [4ade1df](https://github.com/Marwan777777777/HiTechNour-FieldOps/commit/4ade1df9671cc65c41f15fa84ca33b0bf6eff7a7) (27 December 2026). GitHub CI succeeded at that revision. This is evidence of the configured checks, not a claim that the current database, hosting or physical devices have been verified.

## Product capabilities

| Area | Available in the reviewed source | Next improvement |
| --- | --- | --- |
| Worker Today | Site selection, attendance state, location recovery, map, shift summary, assigned work, action shortcuts | Device validation, clearer hierarchy and real-user feedback |
| Attendance | GPS/geofence checks, device binding, offline queue, review requests, missed-punch correction | HR escalation and payroll locking/adjustments; clarify mock-location policy |
| Scheduling | Daily distribution, assignments, workforce skills and schedules | Capacity planning, assignment conflicts and workload |
| Projects | Customers, contacts, quotation revisions, project/site links, work orders, tasks and basic boards | Project overview, list/board/calendar views, dependencies, milestones and handover |
| Field documentation | Daily reports, progress, blockers, evidence and expenses | Streamlined forms, drawing annotations and commissioning workflows |
| People | Employee lifecycle, leave, skills, history, password reset/change | HR staffing fulfillment, policies, training and approvals |
| Organization | Departments, teams, reporting lines, dated memberships, scoped grants, module settings | Pilot configuration and department-specific experiences |
| Commercial handoff | Pre-sales scope and revisions, Installation review, HR staffing requests | HR acknowledgement/fulfillment, contract-to-project activation and delivery |
| Knowledge | Manuals, revision records, incidents and permission-filtered exact search | File ingestion, reviewed articles, semantic retrieval and cited assistance |
| Leadership | Admin operations and CEO read-only visibility, structured audit, dual-control role elevation | Manager/VP workspaces, consolidated actionable executive summaries |

## Roles and authorization

Employee, manager and senior roles participate in field attendance and operational work.

Administrators manage permitted company operations. Assignments, project access and delegated approvals require explicit scopes.

CEO currently has broad company-level read access, including existing sensitive executive desk reads. Confirm detailed payroll/location access rules before broad rollout.

Elevated admin or CEO grants require a different authorized administrator to approve. A title or reporting line alone does not grant access.

Suspension, archival and reinstatement preserve employment and attendance history. Existing passwords are never displayed; recovery uses a temporary password that must be changed.

Cross-tenant identity switching, independent commercial provisioning and a full VP role are future work.

## Attendance semantics

A successful GPS punch records actual device evidence. Offline submissions remain pending until a confirmed server result. Manual attendance may omit device GPS. A requested historical time is separate from the request creation time. Missed punches need independent review and must not create a confirmed shift until approved.

The current missed-punch code uses a seven-Cairo-calendar-day window. Older requests stay pending for HR escalation. A real locked-payroll-period configuration and controlled adjustment workflow are still missing; the current lock helper is a placeholder. Do not imply payroll is protected by a lock feature that has not been implemented. Review the older mock-block policy before changing current GPS risk handling.

## First cross-department workflow

Pre-sales records scope and submits a contract. Installation reviews the displayed revision, accepts it or returns technical issues. A revised scope requires fresh approval. After technical acceptance, a staffing request is visible to HR with dates, skills, headcount and access needs. Commercial notes are restricted. Staffing requests do not themselves assign workers.

Knowledge records use revision-aware source access. Unresolved incidents remain unresolved. Future AI answers must cite approved sources and respect tenant, source and revision permissions.

## Technical architecture

| Layer | Technology |
| --- | --- |
| Application | TanStack Start, React 19, TypeScript, Vite |
| UI | Tailwind CSS, Radix primitives, Lucide icons, Geist and IBM Plex Sans Arabic |
| Authentication | Better Auth, session and device enforcement |
| Data | PostgreSQL / Neon; PGlite for isolated local fixtures and fallback |
| Maps | MapLibre GL JS |
| PWA | Service worker, IndexedDB attendance queue, responsive phone and desktop layouts |
| Deployment | Vercel; deployment-time migration runner |
| Quality | Node 22, ESLint, TypeScript, Node test runner, Playwright |

## Repository layout

| Path | Responsibility |
| --- | --- |
| [src/components/](src/components/) | Login, worker, admin and platform desk UI |
| [src/components/worker/](src/components/worker/) | Attendance, site/map and worker-specific components |
| [src/lib/server/](src/lib/server/) | Server functions, validation, access, operational and business logic |
| [src/lib/auth/](src/lib/auth/) | Authentication and session/device gates |
| [src/lib/i18n.ts](src/lib/i18n.ts) | English and Arabic interface messages |
| [migrations/](migrations/) | Ordered SQL schema changes |
| [scripts/](scripts/) | Migration, development and regression tooling |
| [public/auth/](public/auth/) | Approved branding artwork and locally hosted fonts |
| [docs/platform/](docs/platform/) | Architecture, capabilities, migration decisions and pilot |
| [docs/design-references/](docs/design-references/) | Design references and discovery context |
| [.github/workflows/ci.yml](.github/workflows/ci.yml) | Automated checks |
| [.agents/skills/](.agents/skills/) | Repository-specific implementation guides |

## Local development

Prerequisites: Git, Node.js 22.x and npm. Install dependencies with the committed lockfile.

```powershell
git clone https://github.com/Marwan777777777/HiTechNour-FieldOps.git
Set-Location HiTechNour-FieldOps
git switch main
npm ci
```

Before running the application, inspect the environment wrappers and local settings. Use an isolated synthetic or local database. Never use production credentials for tests, start a service from an unverified environment, or print secrets. Remove real outbound mail, push and telemetry configuration from test environments. The dev script binds to all interfaces and initializes the database; use it only in an appropriate isolated environment.

```powershell
npm run dev
```

The configured development port is 8080. Use an isolated local browser session. Device permissions, GPS and service worker behavior require HTTPS or a supported local secure context.

## Verification

```powershell
npm run typecheck
npm run test:app
npm run lint
```

The app suite includes tenant isolation, attendance, queue recovery, workforce planning, account lifecycle, boards, platform contracts, knowledge and missed-punch regressions. Separate tests and physical-device/browser coverage may be needed for a specific feature. Inspect scripts before running them. Record the revision, actual results, fixture type and unverified behavior. CI runs the lockfile install and these standard checks.

## Database and deployment warning

Do not casually run `npm run build` against a configured environment. The build script calls `npm run db:migrate`; Vercel builds can apply migrations to the configured database. The migration runner records applied files by full basename. Never rename an applied migration or restore destructive historical handlers. Validate both clean and populated disposable databases, provide a recovery plan and obtain explicit release approval before production changes.

## Product roadmap

1. **Stabilize and consolidate.** Preserve all history, confirm current main, review outstanding GPS policy, verify upgrade paths and complete missed-punch/HR acceptance.
2. **Build a visible product experience.** Mobile My Day, manager exceptions and a usable desktop Projects workspace. Adopt one visual system across screens, English/Arabic, light/dark, accessibility and realistic populated/empty/error states.
3. **Prove contract to delivery.** Pilot Pre-sales → Installation → HR → Project → scheduled work → evidence → handover. Include scope changes and independent approvals. Confirm one pilot group and authorized backups.
4. **Expand project management.** Useful lists, boards, calendar, milestones, dependencies, progress, documentation and resource allocation. Separate physical sites from projects.
5. **Expand sales, installation and maintenance.** Opportunities, quotations, asset registry, warranties, tickets, scheduled maintenance, materials and costing. Integrate accounting/payroll where practical.
6. **Expand people and knowledge.** HR staffing fulfillment, skills/training, payroll reconciliation, curated manuals and incident library. Introduce permission-aware, cited retrieval only after search and publishing are reliable.
7. **Commercial readiness.** Independent product brand, tenant provisioning, domain and authentication decisions, access review, backup/restore, monitoring, customer onboarding and support.

## Documentation map

- [Project handoff and design gallery](docs/handoff.md)
- [Current-state assessment](docs/platform/current-state.md)
- [Capability matrix](docs/platform/capability-matrix.md)
- [Target architecture](docs/platform/target-architecture.md)
- [Data model](docs/platform/data-model.md)
- [Migration roadmap](docs/platform/migration-roadmap.md)
- [Implemented platform foundation](docs/platform/f02-f10-foundation.md)
- [Account lifecycle](docs/platform/account-lifecycle.md)
- [Password recovery](docs/platform/password-recovery.md)
- [Privilege boundary](docs/platform/privilege-boundary.md)
- [CEO visibility](docs/platform/ceo-visibility.md)
- [Pilot and knowledge plan](docs/platform/pilot-and-knowledge.md)
- [Decisions](docs/platform/decisions.md)
- [Worker reliability](docs/worker-reliability.md)
- [Historical plan](docs/saas-overhaul-plan.md)

## Contribution and release workflow

Keep one canonical project checkout. Sync main before work. A short-lived isolated branch is useful for risky work or concurrent agents, but merge its verified changes and remove the branch after the work is integrated and backed up. Avoid creating an additional long-lived branch for every phase. Keep planning and progress in the repository documentation and use focused commits.

Avoid broad redesigns hidden behind infrastructure-only changes. Every product batch should deliver a usable screen or workflow, explain the user-facing change, and report verification. Preserve production records, existing capabilities, Arabic RTL, offline semantics and scope checks. Do not publish a production-impacting change without owner authorization.

Internal project documentation. Commercial licensing terms and external distribution policy remain to be decided.
