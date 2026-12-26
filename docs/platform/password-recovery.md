# F01.2 — Recovery without administrator-chosen passwords

Local implementation on the F01.1 baseline. This covers the password-reset gap in the [pilot addendum](pilot-and-knowledge.md). It does not add a recovery role, owner grants, or independent approval of privileged resets.

## Behavior

Administrators can invite a person, choose employee, admin or CEO, and issue a temporary password. The server generates that secret. A caller-supplied password is rejected. The temporary password is returned once and is not written to the activity log.

The invited or recovered employee must replace the temporary password after sign-in. Until that change, protected reads and writes fail with `PASSWORD_CHANGE_REQUIRED`. Bootstrap and the post-login device check still run so the change form can appear.

Administrator and CEO accounts cannot be reset from the ordinary People screen. Role create and edit are covered in [F01.3](privilege-boundary.md).

[0020](../../migrations/0020_password_recovery.sql) adds `profiles.must_change_password`. Existing rows stay false.

## Verification

Handler tests cover chosen-password rejection, privileged reset denial, foreign reset denial, forced password change, the post-login device check, and audit rows that omit the secret. Upgrade tests cover the additive column on populated profiles. Browser handover, hosted sessions and production data remain unverified.
