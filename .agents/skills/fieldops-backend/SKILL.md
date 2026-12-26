---
name: fieldops-backend
description: Review FieldOps TanStack server functions, HTTP handlers and attendance rules.
---

# fieldops-backend

Trace src/lib/auth/middleware.ts and src/lib/server/{admin-guard,tenant,http}.ts. Verify session, active profile, organization status, role and target ownership independently. Scope joined rows, counts, exports and notifications. Branding host cannot authorize a write.

For punches inspect field.ts and checkin-engine.ts together. Preserve profile locking, stable event IDs, assignment day, accuracy verdicts and manual audit. Test response loss and suspended sessions with synthetic actors. Assert denied requests leave business rows and deliveries untouched.
