# F01.1 — Account lifecycle and attendance preservation

Local implementation on the F01 baseline. The [pilot addendum](pilot-and-knowledge.md) describes broader access controls for later work.

## Decisions and access

| Current state | Allowed decision | Result |
| --- | --- | --- |
| Pending | Approve registration | Active |
| Pending | Reject registration | Rejected |
| Active | Suspend access | Suspended |
| Active or suspended | Archive employee | Archived |
| Suspended | Reinstate access | Active |
| Archived | Restore for review | Review, still disabled |
| Review | Reinstate access or archive | Active or archived |
| Rejected | None | Rejected |

Only active accounts can work. Existing admin-created accounts default to active. The optional registration approval checkbox explicitly creates a pending employee. The approval queue shows pending registrations and active employees with a pending device. Disabled records remain searchable in People through **Include inactive accounts**. The directory starts with active accounts. Attendance history stays available. Direct, bulk and edited assignments require an active target. Publishing skips drafts for inactive accounts. Existing assignments keep their original employee.

The [transition handler](../../src/lib/server/admin.ts) locks the organization and target, checks the current administrator and compares the submitted state and token version to the locked profile. A repeated or stale request fails even if the account has since returned to its original state. Self-actions and loss of the last active administrator are blocked. The role change path also checks active membership and advances the version.

The profile change, session revocation and audit insert share one transaction. The audit row holds tenant, actor and time. Its detail contains target, previous and new state, action and a controlled reason code. Suspension, archive and rejection offer a reason selector. The server accepts only known codes and uses a fixed default if a caller omits the reason. No credentials or raw notes are recorded. The distinct `account_lifecycle` event preserves the existing [workbook](../../src/lib/server/attendance-excel.ts) treatment of historical `deactivate` records.

## Sessions and offline work

The [Better Auth hook](../../src/lib/auth/server.ts) checks known profiles before issuing sessions. Existing protected requests recheck active membership. The provisioning path for identities without a profile retains its existing bootstrap checks. Every lifecycle transition revokes the target's sessions, including restoration and reinstatement. A reinstated employee signs in again.

During suspension, a reconnecting employee cannot submit an existing attempt. The [queue](../../src/lib/offline-queue.ts) retains the original tenant, user, event ID, payload and device proof. A denied session produces a retry receipt. Another account cannot acknowledge the attempt or send it under its own identity. After reinstatement, the original user can resume on the same browser under existing replay and attendance rules. A supervisor should reconcile disputed events against attendance history. The original offline save time remains informational. No automatic payroll adjustment, device reset or shift closure occurs during a transition.

## Migration and rollback

[0019](../../migrations/0019_account_lifecycle.sql) adds `profiles.account_state`. Active rows become active. Every historically inactive row becomes review regardless of attendance, role or device state. An insert trigger supplies the same mapping for legacy inserts. A constraint keeps the old active flag consistent with the state. Existing identities, credentials, attendance, assignments, devices and reports retain their keys. The migration does not revoke existing sessions by itself.

For a future rollout, rehearse on populated isolated PostgreSQL, confirm recovery and inventory active and inactive profiles. Coordinate schema and all writers before activating the new UI. The [build](../../package.json) invokes migrations. Legacy activation writes cannot satisfy the new constraint. Keep the retired deletion and activation endpoints disabled on every serving version. A rollback to the original application would restore destructive handlers. Use a compatible build with the same denial guards and retain the state column and audit rows. Reconcile decisions made since the backup before any restore. Never restore revoked sessions from a snapshot.

## Verification and scope

Node 22.24.0 with isolated synthetic PGlite. The [handler tests](../../scripts/tenant-handlers.test.mjs) cover F01, both tenants, legacy and forced deletion, pending decisions, stale revisions, competing administrators, audit rollback, retained work, payroll comparison and offline ownership. [Upgrade tests](../../scripts/tenant-upgrade.test.mjs) cover interrupted migration, retry and inactive records with and without punches. A separate local Better Auth exercise verified sign-in rejection and zero new session rows for all disabled states. Browser checks exercised English desktop and Arabic mobile administration with simulated responses. Physical devices, hosted sessions, concurrent PostgreSQL connections and production data remain unverified.

The former signup removal alias and permanent deletion UI are gone. The old endpoints fail closed. Password recovery is covered separately in [F01.2](password-recovery.md). Role grants and self-approval are covered in [F01.3](privilege-boundary.md). CEO visibility is covered in [CEO visibility](ceo-visibility.md). This change does not implement independent approvals, retention policy or external audit copies. Separate site and scheduling operations can still remove assignments. They are outside the account lifecycle. Review these controls before broadening administrative authority.
