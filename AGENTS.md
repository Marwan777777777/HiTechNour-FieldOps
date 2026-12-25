# HiTechNour FieldOps

Work locally on a dedicated branch off main. Inspect git status first and preserve existing work. Phase 0 covers discovery, documentation and safe local verification only. Keep the PWA on Vercel and Neon. No redesign implementation, hosting changes, Capacitor or native dependencies in this phase. Never push or deploy without explicit approval. Leave production data, services and configuration alone.

Read docs/phase0.md and its focused reviews. Treat docs/saas-overhaul-plan.md as historical intent. The mobile concepts are proposals. Preserve both role workflows, English and Arabic RTL, tenant boundaries, audit history and payroll semantics.

Inspect package scripts and their wrappers before running them. Build chains db:migrate. Dev starts on all interfaces and initializes the database. Use a clean local environment with synthetic PGlite fixtures or isolated local PostgreSQL. A dedicated remote development database needs authorization. Never use production credentials, dump environment values, or send test mail, push or telemetry to real recipients.

Use the relevant .agents/skills guide. Prefer Node 22.x and the lockfile. Record tested paths, limitations and any changes to behavior. Keep generated route files out of manual edits.
