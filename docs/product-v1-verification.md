# Product Experience V1 and attendance verification

Local checkout notes for continuing from GitHub. No production data, secrets, or local database files are included.

## What landed on main

- Product workspace and UI refinements, including `c30c554` and the later My Day, greeting, search, and sheet-label commits.
- Optional missed-punch reason: `6bd80c8`.
- Admin self-approval of attendance requests: `cc19623`.
- Rejected GPS attempts stay visible, show the rejection reason, and can be approved: `81af4da`.
- Live shift refresh after approval, dismiss, and reload: `c02de51`.
- Field Tasks no longer stacks worker tabs with the admin mobile bar: `f70e897`.
- GPS review, manual entry, and reversal reasons are optional, matching the missed-punch form.

## Screenshots

- Product V1 before/after gallery: [artifacts/product-v1/gallery.html](../artifacts/product-v1/gallery.html)
- Product V1 handoff: [artifacts/product-v1/HANDOFF.md](../artifacts/product-v1/HANDOFF.md)
- Shift-preview captures: [artifacts/shift-preview](../artifacts/shift-preview)

English light and Arabic dark use `en` and `ar`. The `alt` files reverse those themes.

## Browser verification of the attendance bug

Local preview used loopback Vite, in-memory PGlite, and auth off. No production database.

After approving a missed check-out, My Day showed the shift closed. Recorded attendance had check-in at 01:55 AM and check-out at 02:30 AM. A later check-out showed Rejected, Not recorded, You are not checked in, and Dismiss notice. Dismiss and refresh both stayed not checked in.

On `c02de51`, Tasks still showed worker tabs and admin tabs together. `f70e897` hid the admin mobile bar on Field. Tasks then showed only the worker tabs plus More, and More returned to the desk.

## Checks

- Node 22.24.0 typecheck passed locally after `c02de51`.
- `worker-attendance-state` 12/12 and `tenant-handlers` 32/32 covered the closed-shift and rejected-attempt cases.
- The earlier 38-file suite on the V1 tree was 524/542. Failures were the known PWA metadata cases plus brand-check, auth-invariant, app-env, and write-atomic.
- GitHub Actions typecheck on `f70e897` failed because `fieldDeskTabs` compared a non-field tab id with `"field"`. That comparison is removed in the follow-up commit.

## Left out of the repository

- `fieldops-fixes.zip`
- `artifacts/f01-node` and other local toolchains
- `*.log` verification output
- local PGlite or production database files
