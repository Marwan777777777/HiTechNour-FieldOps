# Recovery without administrator-chosen passwords

Local implementation reconciled with `people.ts`, migration `0020_password_recovery.sql`, and the later role work in `0029_app_roles.sql`. This covers the password-reset gap in the [pilot addendum](pilot-and-knowledge.md). It does not add a recovery role, owner grants, or independent approval of privileged resets.

## Behavior

Administrators can invite a person and choose `employee`, `manager`, `senior`, `admin` or `ceo`. Privileged `admin` and `ceo` invites create an employee account plus a privilege request; a different administrator must approve that request. See [privilege boundary](privilege-boundary.md). The server generates the temporary password. A caller-supplied password is rejected. The temporary password is returned once and is not written to the activity log.

The invited or recovered employee must replace the temporary password after sign-in. Until that change, protected reads and writes fail with `PASSWORD_CHANGE_REQUIRED`. Bootstrap and the post-login device check still run so the change form can appear.

Administrator and CEO accounts cannot be reset from the ordinary People screen. Manager and senior remain field roles and can be reset like employees.

[0020](../../migrations/0020_password_recovery.sql) adds `profiles.must_change_password`. Existing rows stay false.

## Verification

Handler tests cover chosen-password rejection, privileged reset denial, foreign reset denial, forced password change, the post-login device check, and audit rows that omit the secret. Upgrade tests cover the additive column on populated profiles. Browser handover, hosted sessions and production data remain unverified.
