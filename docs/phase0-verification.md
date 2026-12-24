# Local verification and progress

Baseline `4ac4cfe`, clean main tracking origin/main at inspection. Created local `codex/phase-0-discovery` without fetching. No production access, app startup, build, deploy migrator, push, deployment or application edits. The only database executions were disposable synthetic tests, including SQL applied in memory. No production data was copied.

## Results

| Check | Result | Scope |
| --- | --- | --- |
| Locked install | 533 packages installed | npm ci with lifecycle scripts, audit and funding disabled. Registry fetch only. Node engine mismatch warning and dependency deprecations. No manifest or lock edits. |
| TypeScript | Passed | Local tsc --noEmit. |
| ESLint | 0 errors, 10 warnings | location-status-card (1), shift-summary-card (2), use-current-user (1), checkin-engine (3), field (2), people (1). |
| Application suite | 85/85 JS and 151/151 TS passed | Both file lists from package.json test:app. Includes PGlite attendance, manual/reliability, planning, tenant and evidence tests, plus auth helpers, GPS, device, report and presentation logic. |
| Additional Node suites | 102/112 passed | grok-pwa-plugin, migration-plan, sign-out-plan and browser-smoke-verdict. Plugin suite alone repeated 37/47. Initial 124 passing targeted checks overlap these runs and are excluded from totals. |
| Local guides | Seven passed structural checks | Parsed frontmatter with js-yaml, checked name, directory, description, body and placeholders. Bundled Python validator lacked PyYAML. No independent skill invocation test. |

The sandbox refused Node test child processes (spawn EPERM). Used `node --experimental-strip-types --test --test-isolation=none` with explicit file paths per application group and the equivalent JS runner for extra tests. Tests within each group share a process. Node 24.19.0 and npm 11.17.0 were available. Repeat on Node 22.x with standard process isolation before claiming CI parity. Full npm test, browser smoke, device tests, real deliveries, build output and production configuration were outside this run.

**PWA failures.** Seven failing cases cover title and image metadata, document injection and streamed heads. Three cover injected title, install page naming and invalid host fallback. For example, a test expects “Grok App” where the current fallback returns “HiTechNour Field Ops”. Inspect scripts/grok-pwa-shared.mjs and plugin expectations against the approved tenant identity contract before deciding which assertions or outputs to change. No evidence here proves that browser installation fails. CI runs typecheck, test:app and lint on PRs and main pushes. This plugin suite is outside test:app.

## Queue experiments

Executed the TypeScript from src/lib/offline-queue.ts in Node memory with a Map-backed localStorage, window stub and UUID helper replacing its alias import. Used explicit synthetic event IDs. No files, browser profiles or network requests were needed.

| Steps | Expected safe behavior | Observed |
| --- | --- | --- |
| Enqueue IDs 1 through 41 without flushing. Inspect count and last stored ID. | Persist 41 or report capacity failure. | Count 40, last ID 40, no error. |
| Empty fixture. Enqueue A. During the successful send callback for A, enqueue B. Await flush. | B remains pending. | Zero pending. The final write replaced the concurrent enqueue. |

These reproduce storage loss in the module. Whether real UI timing triggers the second sequence requires browser tests. Preserve both as future regression cases. See the [PWA review](phase0-pwa.md) for session, network and device coverage.

## Local development plan

1. Start from a clean environment with no production credentials or remote service configuration. Confirm the database URL is absent from the process and environment files without printing values. This shell had no populated DATABASE_URL or local .env files at inspection. The wrapper imports VITE-prefixed strings from .grok/app-env.json and process overrides win. Never put secrets in client settings.
2. Prefer scripts/tenant-test-db.mjs for two-company synthetic tests. The dev server calls ensureDbReady and the embedded database resets on restart. For integration work use synthetic accounts with auth enabled, outbound calls blocked or stubbed and a loopback-only server. The default dev script binds all interfaces. Avoid startup.sh for an isolated run. Use local PostgreSQL for pooling, locking, upgrade and recovery checks. Docker is optional. Authorize any dedicated remote dev database separately.
3. Inspect command targets again before execution. Build runs Vite followed by db:migrate against the inherited URL. build:dev omits that explicit command but loads application configuration. Preview and browser scripts are not isolation mechanisms. Use separate credentials and destinations for each environment.
4. Add request-level negative tests for each [data blocker](phase0-data.md). Existing tenant tests cover selected triggers, actors, live map and branding. They cannot establish isolation in every admin function. Require account switching, expiry, retries and no foreign side effects.
5. Playwright is locked and installed. Its default Chromium, Firefox and WebKit executables were absent. Plan local browser setup and repeatable synthetic screenshots using fixed data, fonts, time and viewport. Start with employee punch and admin exception review. Use the [product matrix](phase0-product.md), preserve baseline images outside customer data and review intentional differences. Verify GPS, install, suspension, camera and notifications on hardware.

Git and ripgrep were available. psql, Docker, gh and Vercel CLI were absent from PATH. Python was available through the bundled runtime. GitHub, Context7 and Sentry connectors were listed, without accessing accounts. Use local Git now, Context7 for future version-specific questions and GitHub only for authorized collaboration. Sentry skills are available for later privacy-reviewed monitoring. No telemetry setup or new plugin is needed for discovery. Computer use and skill creation capabilities were available. No Capacitor, Android or hosting tooling was added.

## Local files created

- AGENTS.md contains repository operating instructions. Existing .gitignore excludes it. It remains local and will not follow a normal commit.
- docs/phase0.md, docs/phase0-data.md, docs/phase0-product.md, docs/phase0-pwa.md and docs/phase0-verification.md contain the assessment, decisions, tests and progress.
- .agents/skills/fieldops-architecture/SKILL.md
- .agents/skills/fieldops-frontend-design/SKILL.md
- .agents/skills/fieldops-backend/SKILL.md
- .agents/skills/fieldops-database/SKILL.md
- .agents/skills/fieldops-mobile/SKILL.md
- .agents/skills/fieldops-testing/SKILL.md
- .agents/skills/fieldops-release/SKILL.md

Ignored node_modules was populated from the existing lockfile. Existing tracked files and original documentation are unchanged. All authored files remain local and uncommitted.
