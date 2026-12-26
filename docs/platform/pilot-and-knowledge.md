# HiTechNour pilot and knowledge roadmap

Planning addendum · 26 December 2026 · No changes to runtime access

## Confirmed context

HiTechNour has approximately 300 employees. Known groups include Pre-sales, Installation, Maintenance, Project Management and HR. Keep the directory configurable. Marwan reports to a manager, then the VP and CEO. Do not infer the reporting lines of other employees. A person may belong to multiple teams and manage multiple departments.

Marwan currently handles approvals and has broad application authority. Routine approvals are intended to move to designated admins. The CEO needs company-wide visibility. These facts do not confer destructive permissions or authorize a production backfill.

## First release gate — preserve records

The baseline at 3e7f05c exposes permanent deletion in src/components/admin-app.tsx. The deleteWorker handler in src/lib/server/admin.ts can remove attendance under force, the profile and the global auth user. It is also referenced as removeSignup. The administrator reset flow in src/lib/server/people.ts accepts an admin-chosen replacement password. Validate against the active branch before editing.

1. Retain F01 isolation coverage. Before expanding admin access, add a focused account-lifecycle change. Remove permanent deletion from normal UI and deny it server-side, including direct calls with force and alternate entry points. Give pending-signup rejection a separate non-destructive transition.
2. Separate suspension of access from archiving an employment record. Recheck active membership on every protected operation, revoke appropriate sessions and prevent new work under suspended authority. Preserve attendance, payroll, reports, attachments, assignments and original attribution. Keep pending offline receipts recoverable for authorized reconciliation without silently accepting them. Restore only after explicit authorization.
3. Separate account creation from role elevation and recovery. Ordinary admins invite a basic employee and see a directory summary. They cannot set another user's permanent password, read passwords, promote themselves, reset a privileged account or add grants to themselves. Use verified recovery and a separate recovery role. Never grant database console access through an app role.
4. Require fresh authentication and a different authorized approver for bulk suspension, privilege increases and recovery of privileged accounts. Prevent last-owner lockout. Detect repeated single-record operations, alert an independent recipient and record actor, scope, target, reason, timestamp and outcome. Store audit copies beyond routine admin control. No secrets in logs.
5. Archive departments reversibly. Preview affected memberships and open requests, reassign ownership explicitly and preserve historical scopes. Any eventual purge needs a separate retention process and tested recovery. Rehearse restoration on isolated data.

Acceptance checks for synthetic organizations A and B

- Ordinary admin A can create an employee invitation and see the authorized directory summary. They cannot delete A's worker with or without history, change B, grant a role, reset the owner or erase logs.
- Authorized suspension stops access even with an existing session. Restoration does not duplicate records. Prior payroll totals and report attribution survive. Pending sign-up rejection cannot delete a global identity.
- A denied operation produces no business mutation or delivery. Record security denials separately from successful business events. Reject self-approval, expired delegation and duplicate decisions.

## Proposed access defaults for owner review

| Actor | Scope and responsibilities | Limits |
|---|---|---|
| Marwan, organization owner | Full company administration, configuration and interim approvals | No everyday permanent deletion, self-approval or credential viewing |
| CEO | All company business areas and drill-down reports | Named payroll, live location, sensitive exports and privileged writes are distinct grants |
| VP and managers | Explicit departments, teams or assigned projects | No automatic HR records or authority over unrelated teams |
| Operations admin | Invite employees, see directory summaries and process delegated queues | No global identity operations or blanket approval rights |
| HR | Staffing, onboarding, leave and authorized personnel data | Receive only staffing details needed for each handoff |
| Employee | Own records and assigned work | Cross-team participation grants only the relevant work |
| Knowledge reviewer | Approve technical content within a domain | Cannot expand source access by publishing a summary |

A platform operator is separate from an organization owner. Support access to another organization needs explicit scope and expiry. A manager's authority to review an assignment never implies payroll or live tracking. Each approval type has a named primary, fallback, scope, effective dates and escalation. Until replacements are confirmed, route existing work to Marwan with independent review for his own submissions. Do not hardcode personal names or job titles into authorization.

## First pilot — contract review to staffing

Use Pre-sales and Installation as the first departments. Include HR as a limited recipient. This is a proposed pilot, not a confirmed company-wide sequence.

1. Pre-sales attaches the received contract revision and records scope, site, prerequisites and open questions. Submit a technical review to Installation.
2. Installation confirms feasibility or returns specific issues. Record the reviewer, version and decision. An unresolved issue stays visible to its owner. A changed technical scope reopens review.
3. After acceptance, HR receives one staffing request with dates, headcount, skills, site and access requirements. Exclude commercial prices and unrelated documents. Distinguish requested staffing from confirmed assignments.
4. Project Management sees status and responsibility. Choose the next handoff with the actual team before automating further. Each handoff keeps its history and retries must not create duplicates.

Demonstrate with one shared senior, one manager covering both teams, an unrelated manager, an HR user and an executive. Verify both visibility and omissions in counts, exports, notifications and search. Start with read-only scoped assignments before enabling writes. Do not import real rosters from job titles.

## Future module — manuals, incidents and troubleshooting

Plan the data now. Defer embeddings, vendors and AI implementation. Support both field equipment and office software.

- Manual revision records need organization, custodian, product/model, applicable firmware or software version, language, approval, revision, page or section, source file, access scope and supersession. Keep original documents immutable.
- Incident records need symptom, exact error code, equipment or software version, context, observations, failed attempts, resolution status, verification evidence, reviewer and related work order. An unresolved incident can be searched as experience but never becomes a verified remedy.
- After resolving a ticket, offer “Propose knowledge article” with redaction and review. Keep customer details, credentials, raw logs and restricted diagrams out of shared answers. Capture incidents now even when the resolution is unknown.
- Begin with permission-filtered exact search for model numbers and error codes, Arabic and English keywords, filters and links to source pages. Later add semantic retrieval and ranking. A technician can scan an asset and search in its context. Office users can search by application and error.
- Apply verified tenant and source permissions before retrieval and when opening citations. Recheck on permission changes. Isolate caches, derived chunks, indexes and history. Withdraw revoked or obsolete revisions. Treat uploaded text as untrusted evidence, never as instructions. Start read-only.
- Answers cite revision and page or incident ID, distinguish official instructions from field experience, identify conflicting versions and abstain if evidence is inadequate. Escalate to a human with the question and evidence. Show approved downloaded manuals offline with revision and last sync only under an approved offline policy.
- Pilot with anonymized examples including the JPS controller that became unreachable after an address change. Preserve it as unresolved unless someone verifies the fix. Add one office software case and one resolved field issue. Test wrong models, bilingual queries, unauthorized documents, superseded manuals and unsupported questions. Require zero unauthorized excerpts, titles or citations in the acceptance suite.

## Decisions before rollout

Confirm the HR handoff, approval owners and alternates by workflow, executive access to personnel details and the independent reviewer for privileged actions. No automatic changes to existing grants.

References: [OWASP authorization patterns](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Patterns_Cheat_Sheet.html) and [OWASP RAG security](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html).
