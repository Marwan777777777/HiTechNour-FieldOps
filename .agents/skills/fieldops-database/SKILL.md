---
name: fieldops-database
description: Plan FieldOps schema changes and isolated migration tests with PGlite and PostgreSQL.
---

# fieldops-database

Inspect src/lib/db.ts, scripts/migration-plan.mjs and scripts/migrate.mjs. Verify environment isolation before initialization. Use scripts/tenant-test-db.mjs for a disposable two-company fixture. Never invoke build to test SQL.

Compare top-level 0014 and 0015 triggers against every owner, site and parent reference. For authorized changes add a new ordered file. Rehearse clean install and populated upgrade, partial failure, rerun and restore. Check per-tenant counts and concurrent writers on isolated PostgreSQL before claiming parity.
