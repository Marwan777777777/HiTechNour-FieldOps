# CEO visibility

Local implementation after the owner confirmed that the CEO can see company records and that administrators can set roles on create and on existing accounts.

## Behavior

[0021](../../migrations/0021_ceo_visibility.sql) added `ceo`. [0029](../../migrations/0029_app_roles.sql) also allows `manager` and `senior`. Existing rows stay valid.

CEO uses the same desk shell as an administrator and can sign in on a computer. Company-wide reads go through `requireDesk`: overview, people, attendance, payroll exports, live map, leave inbox, reports, schedule, surveys, announcements, activity and site operations. Tenant boundaries still apply. A CEO in one organization cannot read another.

Writes stay on `requireAdmin`. A CEO cannot create users, change roles, reset passwords, review punches, approve leave, change sites, save site operations, or punch attendance. Desk screens hide those write controls for the CEO and keep review actions with administrators. Operations screens show company records to the CEO and keep field and review actions with workers and administrators. The field punch tab is hidden for the CEO.

Administrator and CEO passwords cannot be reset from the ordinary People screen.

## Verification

Handler tests cover CEO reads inside the tenant, foreign exclusion, denied writes, and desktop login. Upgrade tests cover the widened role check on a populated database. Browser administration, hosted sessions and production data remain unverified.
