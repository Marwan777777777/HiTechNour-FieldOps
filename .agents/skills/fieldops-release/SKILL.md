---
name: fieldops-release
description: Assess FieldOps Vercel release readiness, migration risk and rollback planning.
---

# fieldops-release

Review only unless explicitly authorized. Compare package.json, scripts/migrate.mjs, vite.config.ts, vercel.json and public/sw.js. Identify which builds inherit a database URL. Verify preview isolation, separate report recipients, cron authorization and delivery deduplication from sanitized evidence.

Require a rehearsed restore, backwards-compatible schema and old-client queue recovery. A code rollback leaves committed SQL in place. Report unverified controls and stop before any push, deployment or production change.
