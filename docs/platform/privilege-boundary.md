# F01.3 — Role grants and self-approval

Local implementation on the F01.2 baseline. Administrators can invite people, choose a role, and change the role of an existing account. They still cannot approve their own leave, attendance, reports, expenses or device requests.

## Behavior

[createWorker](../../src/lib/server/people.ts) accepts `employee`, `admin` or `ceo`. The server still issues a temporary password. Pending approval is allowed only for employees.

[setWorkerRole](../../src/lib/server/people.ts) locks the tenant and target, requires an active member, writes the new role, advances the token version and records `set_role`. An administrator cannot demote themselves. The last active administrator cannot be demoted. A foreign target stays `WORKER_NOT_FOUND`. CEO accounts cannot grant roles.

Review handlers reject `SELF_APPROVAL` before any status change, notification or audit write. A second decision on the same pending record still fails. Foreign targets remain `WORKER_NOT_FOUND` or `NOT_FOUND`.

Company-wide CEO visibility is covered in [CEO visibility](ceo-visibility.md).

## Verification

Handler tests cover promotion to CEO, demotion back to employee, foreign role-change denial, self-demotion denial, self-leave rejection with no status change, a successful review of another employee, and rejection of a duplicate decision. Browser administration, hosted sessions and production data remain unverified.
