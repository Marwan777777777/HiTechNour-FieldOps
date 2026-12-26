# Worker attendance reliability

## Routing

The worker now uses the organization's accuracy limit returned with each eligible site. The default remains 150 m. The location advisory describes precision, while the punch plan decides whether to submit a direct punch, a review, or neither. The existing server remains authoritative for attendance, payroll, device signatures, tenant scope and assignments.

| Synthetic example at a 100 m site | Expected path |
|---|---|
| 20 m from center, accuracy ±110 m, default policy | Submit now, show estimated location until a receipt |
| Same reading, company limit 80 m | Request approval |
| 180 m from center, accuracy ±90 m | Submit under existing server overlap allowance |
| 180 m from center, accuracy ±10 m | Outside, retry |
| 20 m from center, accuracy ±160 m, default policy | Request approval after refinement |
| Prior check-in still under review | Check-out also needs review |
| Device offline with valid direct punch | Keep signed action locally, no confirmed timer |
| Review receipt pending supervisor decision | Show pending review, never attendance accepted |

A precise fix that misses the geofence and its accuracy allowance cannot be submitted directly even if the original advisory grants a small perimeter tolerance. A large site with a fully contained uncertainty circle and the existing poor-accuracy check-out exception keep their server rules.

## Deployment checks

Run npm run test:app, npm run typecheck and npm run lint. In a synthetic tenant verify a change in published assignments on resume, network recovery and the Cairo date boundary. Confirm an unavailable draft site requires explicit reassignment and no queued attendance is retargeted. Check both languages on an installed Android and iOS PWA.

Track review requests per 100 attempts by accuracy band, site radius, distance and direction. Count paired check-outs separately from the initiating check-in. The activity log alone cannot identify the cause. Never infer an approval rate from the number of approval events without the total attempts.

## Local verification

Node 24.19, synthetic PGlite and Edge at 390 × 844. The 292 application tests passed, including the newly wired worker suites. Type checking and the local production build passed. The Windows build used a temporary launcher for Vite and skipped migrations. Lint reported five warnings and zero errors. Browser fixtures exercised indoor check-in, approval pending during refresh, Arabic RTL, outside-site guidance, offline save and draft preservation after reconnect and assignment removal. The draft remained blocked until the worker explicitly moved it. Physical devices, real GPS and production records were not tested.

## Phase 2B worker Tasks

Workers can filter work orders by due or completed, switch to a status board, open the existing update form, and jump from a current assignment to its site. Due includes overdue and due today by the server's Cairo date. Site tools groups the overview, quantities, blockers, team and evidence. Leave opens from the Tasks header.

A site radius of 2,500 m describes a 5 km diameter. Under the default accuracy limit, a GPS reading with an 800 m uncertainty radius passes the location check through 1,700 m from the center. At 2,200 m it requires review for check-in. At 3,301 m it is fully outside. Active checkout retains its poor-fix exception. These are regression tests of existing behavior. No attendance policy, tenant permissions or payroll rules changed in this phase.

Local checks used Node 24.19 and synthetic data. All 295 application tests passed. The build used the temporary Windows Vite launcher with migrations skipped. Edge with mocked responses covered English and Arabic, light and dark, 320 and 390 px widths, filters, board, opening the update and leave forms, assignment navigation and all five site tools. Switching sites while checked in preserved the original checkout target. No live submissions, physical devices or production records were tested.

## Phase 2C Reports and Expenses

Workers can filter records by status and switch between the current site and all sites. Totals cover the selected site scope across all dates. The daily report action opens the latest version for the current site and Cairo date. It resumes drafts and returned reports with reviewer feedback, or displays submitted and approved reports.

Local verification covered English and Arabic in Edge at 320 and 390 px, including resuming returned reports, retaining expense drafts, and switching sites. All 295 application tests passed with synthetic data on Node 24.19. TypeScript passed and lint reported five existing warnings. Browser checks used mocked responses.
