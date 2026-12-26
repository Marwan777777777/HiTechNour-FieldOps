# Role grants, dual control, and self-approval

Local implementation reconciled with `people.ts`, migration `0029_app_roles.sql`, and `scripts/boards-roles.test.mjs`. Administrators can invite people and edit current accounts. Promoting someone to `admin` or `ceo` does not take effect until a different administrator approves the privilege request.

## Behavior

[createWorker](../../src/lib/server/people.ts) accepts `employee`, `manager`, `senior`, `admin` or `ceo`. Privileged roles are stored as `employee` until approval. The server still issues a temporary password. Pending account approval is allowed only for employees.

[setWorkerRole](../../src/lib/server/people.ts) locks the tenant and target, requires an active member, and can set `employee`, `manager` or `senior` immediately. A change to `admin` or `ceo` writes a `privilege_requests` row with the target's current role and `token_version`. An administrator cannot demote themselves. The last active administrator cannot be demoted. A foreign target stays `WORKER_NOT_FOUND`. CEO accounts cannot grant roles.

[decidePrivilegeRequest](../../src/lib/server/people.ts) locks the request and the target, rejects self-approval by the requester or the target, and rechecks the target role and `token_version` against the snapshot taken when the request was created. An intervening role or session-version change fails with `STALE_PRIVILEGE` and leaves the request pending. Approval then writes the requested role, advances `token_version`, and records `set_role`.

Review handlers reject `SELF_APPROVAL` before any status change, notification or audit write. A second decision on the same pending record still fails. Foreign targets remain `WORKER_NOT_FOUND` or `NOT_FOUND`.

Migration [0029](../../migrations/0029_app_roles.sql) adds `manager` and `senior` to the role check and creates `privilege_requests`. Migration [0033](../../migrations/0033_review_publish_privilege.sql) stores the target role and token snapshot used by the approval recheck.

Company-wide CEO visibility is covered in [CEO visibility](ceo-visibility.md). Manager and senior stay field roles.

## Verification

Handler tests cover promotion to CEO, demotion back to employee, foreign role-change denial, self-demotion denial, self-leave rejection with no status change, a successful review of another employee, rejection of a duplicate decision, and dual-control privilege approval. Browser administration, hosted sessions and production data remain unverified.
