---
name: fieldops-testing
description: Select and interpret FieldOps Node, synthetic database and Playwright checks.
---

# fieldops-testing

Compare package.json test:app with .github/workflows/ci.yml. Use Node 22.x for CI parity. Verify fixtures construct in-memory PGlite and mock external calls. Run targeted Node tests, then typecheck, test:app and lint when isolated. Record nonstandard flags and avoid double-counting overlapping suites.

Review scripts/browser-smoke.mjs and its destination before use. Require local synthetic accounts, stub outbound integrations and exercise both roles in English and Arabic. Include offline replay and a foreign-tenant denial. Keep screenshots free of real identities and coordinates.
