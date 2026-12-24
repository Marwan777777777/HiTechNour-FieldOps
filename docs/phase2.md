# Phase 2 · Offline attendance and PWA recovery

Local implementation following [Phase 1](phase1.md). No schema, payroll formula, hosting, production configuration or native project changes.

## Worker behavior

- In an already open, unlocked field view, both direct punches and attendance review requests are signed and saved before submission. The worker sees the direction and local save time, in English or Arabic, across worker tabs. That time is informational. A completed IndexedDB transaction is required before reporting a local save. Storage failure prevents sending.
- Each organization and user can have **one unresolved action per browser origin**. A second attempt fails visibly without overwriting the first. This replaces the old 40-entry truncation. A worker who remains offline through the next shift boundary must contact a supervisor for an audited correction. The app does not infer that an offline check-in opened a paid shift.
- The same event ID is retried on reconnect, foreground return, page restoration, reopening the field view or manual retry. Automatic retries back off and stop after five failures until another recovery trigger. A 15-second client timeout does not imply rollback. A 30-second IndexedDB claim prevents competing tabs from submitting the same pending action simultaneously. After claim expiry, a late response cannot replace a newer claim or attempt.
- An accepted receipt triggers a fresh authenticated home read and history, team and overview invalidation. If refresh fails, retry refreshes without resending the acknowledged action. A rejection remains visible until the worker closes it after refresh. A pending review remains subject to supervisor approval. An unmatched receipt cannot clear an attempt.
- Session expiry and account changes preserve unsent work. Return using the **same account and browser**. A different tenant or user cannot submit that pending action under their own session through the sync handler. Older localStorage items lack trustworthy ownership. They remain untouched with a generic warning. Supervisors should reconcile them against attendance history before clearing browser data. There is no automatic attribution or import.

## Time and identity

The server derives identity from the current session and checks it against the attempt before any attendance operation. The existing GPS, leave, assignment, device, rate-limit, reversal and audit rules still apply to new punches. A signed duplicate can retrieve a matching committed event even if leave or device approval changed afterward. Reversed entries and mismatched event content are not accepted as successful retries. The database uniqueness constraint remains the final duplicate guard.

Server receipt time remains the payroll timestamp for a new direct punch. The original GPS fix stays separate. A delayed attempt can therefore land on another Cairo business day. Review submission ignores client-supplied attempted time on the new sync path. Disputes still require the existing review or manual correction workflow.

## Recovery and limits

The worker caches a static bilingual recovery document and versioned assets. It does not retain authenticated navigation responses. Failed navigation or gateway outages show recovery instructions and a retry link. A fresh launch requires connectivity and authentication to open field data. No background delivery while closed is promised. Updates wait for old clients to close. Only FieldOps versioned shell and asset caches are removed.

Pending data includes coordinates, device proof and optional review text. IndexedDB is origin-local storage. It does not protect against someone with browser storage access, user deletion, OS eviction or device loss. Pending records have no automatic expiry. Agree on a retention and shared-device recovery policy before rollout. Offline evidence upload and report drafts are outside this attendance change.

## Source and verification

Both test:app file lists passed locally with 102 JavaScript and 151 TypeScript tests, 253 total. Node 24.19.0 ran the groups with `--test-isolation=none` because of sandbox child-process restrictions. TypeScript passed and ESLint returned four pre-existing warnings with no errors. The separate Phase 0 branding and metadata suite was outside this run.

| Area | Files |
| --- | --- |
| Storage, replay and UI | `src/lib/offline-queue.ts`, `src/lib/use-attendance-queue.ts`, `src/components/worker-app.tsx`, `src/lib/i18n.ts` |
| Session changes and updates | `src/routes/index.tsx`, `src/components/field-app.tsx`, `public/sw.js`, `public/offline.html` |
| Server receipt and reconciliation | `src/lib/server/field.ts`, `src/lib/server/checkin-engine.ts` |
| Tests | `scripts/offline-queue.test.mjs`, `scripts/tenant-handlers.test.mjs`, `scripts/offline-browser.mjs`, `package.json` |

The queue tests use synthetic storage and a controlled clock. The handler tests use synthetic signatures and PGlite with the transport and session boundary substituted. The standalone Playwright check uses a temporary headless Edge profile, a loopback-only fixture, the actual worker and transpiled IndexedDB module. It verified two-tab contention, offline reload, bilingual recovery, cache separation, retry after reload and waiting updates. It does not mount the full application.

Before release, verify real session expiry, permission revocation, storage pressure, interrupted GPS capture, overnight reconnect and app upgrades on Android Chrome and iOS Safari in installed and browser modes. Use isolated synthetic accounts. Verify Node 22 CI parity and PostgreSQL concurrency separately.
