---
name: fieldops-architecture
description: Trace FieldOps route, component and server boundaries for change impact reviews.
---

# fieldops-architecture

Start at src/routes/index.tsx and src/components/field-app.tsx. Trace the affected role through worker-app or admin-app, query state, server function or api/v1 handler, then SQL and migrations. Include cache, notification, export and offline consumers. Distinguish a table or endpoint from a wired user journey.

Check vite.config.ts and server/middleware for delivery changes. Document the smallest compatible change and both roles' regression paths in docs. Avoid editing routeTree.gen.ts by hand.
