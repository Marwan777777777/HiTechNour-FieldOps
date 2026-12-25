# FieldOps · Phase 2A worker discovery

[Open the 60-image gallery](index.html) · [English Today](inside-fold.png) · [Arabic Today](arabic-fold.png) · [Small phone](small-fold.png) · [Desktop](desktop.png)

**Decision proposed** — keep Today, Tasks, Reports, Expenses and Me. Make the intended site, recorded shift and one safe next action immediately visible. Keep the approved sign-in unchanged.

## What the worker experiences

The root route checks the session. Sign-in enforces mobile access for workers. FieldShell loads the tenant and home data, then the worker goes through biometric enrollment/unlock or PIN setup/unlock. Returning after more than 30 seconds hidden can require unlocking again. A pending account gets Retry. Removed, deactivated or unauthorized sessions can return to sign-in. Administrators have a separate shell with an embedded worker view and different device rules.

The shared header has branding, theme, language, alerts and sign-out. WorkerApp places attendance recovery above every tab and a fixed five-button bar below. These are local tabs on /, without distinct URLs. Switching tabs remounts the workspace, losing temporary site choice and potentially unsaved form state. A fresh mount opens Today. Alerts are a popover. Leave, history and announcements have no separate routes.

| Destination | Rendered features and actions |
|---|---|
| [Today](inside.png) | Greeting and sync line, device warnings, pending reviews, enable push, site and task, GPS, punch, grouped site picker, elapsed shift and four recent personal punches, map, latest announcement and open surveys, repeated assignment, tenant punch feed, then the operations workspace. Enable or retry GPS, change site, check in/out, send for approval, explain an exception, retry sync or dismiss a settled rejection, answer a survey, raise a blocker or go to reports/expenses. Due, overdue and undated unfinished orders span sites. |
| [Tasks](tasks.png) | Starts on Work orders. Choose a site, list or board and update assigned orders with status, completion notes and optional photo. Horizontal tabs expose overview, BOQ and progress, blockers, workforce and evidence/documents. Update installed/tested quantities with revision checks, raise blockers with owner, priority, affected work and evidence, resolve/escalate, inspect presence, photos and documents. |
| [Below Tasks](leave.png) | Annual, sick, day off or emergency leave with dates and reason, current leave warning and recent decisions. Published current/future assignments with dates, task and instructions, teammate contact and phone links. These remain below the workspace as its inner tab changes. |
| [Reports](reports.png) | Site or all-sites history. Create daily reports with date, work, problems, materials, next day, notes and photo. Save draft or submit, inspect feedback, resume latest eligible own draft/returned version, view and print/PDF a snapshot. [Other field reports](other.png) also includes surveys, title, body, priority, optional compressed photo, previous submissions and [site issue categories](issue.png). |
| [Expenses](expenses.png) | Site or all-sites history, EGP approved and submitted totals, status and review note. Enter amount, category, description and date, attach receipt and save. |
| [Me](account.png) | Edit name and phone, save with locale, read alerts and mark read. [History](history.png) expands below the profile with monthly attendance, hours heatmap, paged punches, distance, status and flags. The [bell](alerts.png) also lists notifications, mark-read and push actions. |
| Shared access | A pre-approved unbound profile may bind on first valid signed action. Unapproved, changed, conflicting pending or mismatched devices can block attendance. The profile approval flag alone cannot prove this handset is authorized. Only admins create orders, edit project settings and ordered/delivered quantities, manage distribution and decide approvals. |

## How the distribution board affects Today

Admin scheduling can hold drafts and publish date ranges for a day or site. Publishing notifies affected workers. Home reads published assignments covering the Cairo date, ordered by start date, capped at 20. There is no guaranteed primary assignment or stop order. Assignment task text and separate operational work orders are different records.

- With assignments, check-in choices are the assigned active sites. With none, attendance falls back to active tenant sites. An open shift can check out at another active site. These choices remain subject to server checks including approved leave. Operations only offers currently published active sites to workers. Prior personal reports and expenses can still be available.
- [Two-site evidence](multiple.png) shows Atlas Tower in the greeting and workspace. GPS selects closer Delta Plaza, yet its card shows Atlas's task. The picker sorts sites by straight-line distance, grouped by site group, and stops automatic switching after manual selection. The other selector is independent. Legacy reports silently use the first assignment or first available site.
- Operations refreshes every 60 seconds and on focus. The tenant punch list polls every 30 seconds. Home has no matching assignment polling. A newly published or withdrawn assignment can therefore disagree with the current card until home refreshes. Reconcile on resume, day change and explicit refresh. Never retarget an already signed submission.

## Findings ranked by field impact

| Priority | Evidence and consequence | Phase 2A response |
|---|---|---|
| 1 · High | Wrong site or task context in the two-site case. A hurried worker can file against the wrong job. | Distinguish assigned, selected and open-shift sites. Keep one explicit selection where eligible. Confirm a different work destination before opening a form. |
| 2 · High | The Leaflet geofence intercepted a tap on Tasks at 390 × 844 in both languages. The [first screen](inside-fold.png) looks navigable. Scrolling past the map restored access. | Isolate map layers beneath navigation, dialogs and focus targets. Test actual taps at multiple scroll offsets. |
| 3 · High | [Already denied](denied.png) says locating because permission state is denied but acquisition never starts. [Denial during acquisition](refused.png) shows the correct recovery. [No sites](empty.png) also implies waiting for GPS despite a fix. | Resolve permission and site availability before distance. Show settings guidance or contact dispatch as appropriate. |
| 4 · High | [Review pending](review.png) coexists with “No pending punches”. [Rejected](rejected-result.png) and [saved offline](offline-result.png) still show green “Ready (Verified)”. The former provides Close without explaining how to reconcile a site change. | Lead with the result and next step. Label readiness as GPS only. Keep rejection reason, attempted site/time, recovery and history visible. |
| 5 · High | [Weak GPS](weak.png) offers Retry GPS, Request Attendance Review and Send check-in for approval together. One path supplies an automatic reason, another asks for text. | Use the existing punch plan for a single primary action. Explain the alternative and preserve the manual exception path. |
| 6 · Medium | Baseline Today measured 1,572 px high, 1,954 with a notice and survey. Report/expense shortcuts are below repeated site, assignment, map and team information. The shortcuts switch tabs and require another tap. | Put work shortcuts near the shift summary. Defer the full map, team feed and announcements. Preserve existing access. |
| 7 · Medium | Small muted metadata, a 32 px call target, compact GPS controls and horizontal tabs hinder outdoor one-handed use. The Tasks label opens Work orders, leave is buried and history is under Me. | Minimum 44–48 px targets, legible status text, explicit labels, stronger focus and deliberate Arabic wrapping. Keep the five destinations. |

## Attendance decisions and technical limits

| Actual state | Recommended lead message or action |
|---|---|
| Account/device blocked, queue unreadable or session expired | Explain the specific prerequisite. Retry access, seek approval or reauthenticate as the same worker. Preserve unresolved work. |
| Saved locally, sending or retryable | “Saved on this device · awaiting confirmation.” Show local save time, reconnect/retry and block another attempt. Do not start a timer or assume a paid shift. |
| Rejected or refresh failed | Explain the reason and recovery. Retry refresh for an acknowledged event without resending. Allow dismissal of a rejection only when reconciled. |
| Review submitted | Show supervisor decision pending separately from local sync. A pending check-in can lead to a check-out request. An open shift with pending check-out waits. Never infer approval. |
| Missing permission, acquiring, refining, timed out or outside | Enable, open settings guidance, wait, retry or move closer. Offer review only where supported. No eligible site takes precedence over a location spinner. |
| Eligible before check-in or after check-out | Name the selected site and show Check in if allowed. Keep the last recorded exit visible after checkout. Do not assume the workday is finished. |
| Active shift | Check out when permitted. Distinguish the original site from the destination. Elapsed time requires a known start and is informational. Keep server-recorded totals separate. |

**GPS.** Browser Geolocation and Permissions APIs feed the acquisition controller. It refines for up to 20 seconds and reaches timeout after 45 seconds without a fix. The advisory uses distance to center, radius and accuracy. Typical ready cases are inside with accuracy up to 50 m or up to 15 m beyond with accuracy up to 20 m. A radius above 500 m can accept a fully contained uncertainty circle. Over 150 m accuracy generally indicates insufficient precision. Other boundary cases use a 30 m advisory buffer. The punch plan separately checks actual overlap, simulated readings and pending direction. A weak overlapping check-in may require approval, while a weak overlapping check-out may be sent directly and flagged. Keep these functions and server validation authoritative.

**Recovery.** The open, unlocked app signs and persists one outstanding action per tenant/user/browser origin in IndexedDB. Cross-tab coordination, event IDs, receipt matching, bounded retries, return to foreground and manual retry matter. An accepted review receipt can mean submitted for review. Session changes preserve pending work. Legacy local storage requires reconciliation. A cold offline launch only has recovery guidance. There is no equivalent durable queue for reports, expenses or leave. An unresolved action spanning another punch requires supervisor reconciliation.

**Data and privacy.** Bootstrap includes profile, device state, unread count, sites with address, coordinates, radius and group, assignments, openSiteId, shift state, rounded todayHours, up to 30 personal events and five pending reviews. A shift opened before today may lack its start in today's timeline. The separate team feed queries up to 200 tenant punches including prior open shifts, not just personal history. Confirm its intended audience before giving it more prominence. Narrowing data access requires server enforcement.

## Proposed Today hierarchy and scope

1. **Compact shell** — tenant identity, date, alerts, language/theme and accessible account actions. Keep the five tabs and safe-area spacing.
2. **One status area** — show exceptions first. Distinguish sync, review, GPS and shift state with words as well as icons.
3. **Contextual site and attendance card** — eligible site selector, matching task/instructions, GPS accuracy and boundary distance, one large thumb-reachable action. Expand the real map only on demand. Use the approved typography, cyan accents, geometry and light/dark surfaces. Avoid decorative city art behind operational data.
4. **Shift summary** — elapsed time when known, recorded hours, latest personal event and history. Follow with due tasks and site-aware report, expense and blocker actions. Group team activity, notices and surveys below.

**Frontend now** — reuse BrandMark, Sheet, Lucide, location guidance, PrimaryPunchControl, ShiftSummaryCard, HoursHeat, query and queue hooks. Share approved Geist and IBM Plex Sans Arabic tokens deliberately. Auth styles are scoped and the worker currently uses older system/Inter and blue tokens. Validate tenant contrast, RTL, large text and low-connectivity recovery. Leaflet with OpenStreetMap already plots the worker, selected site and radius. Coordinates and Haversine distance support straight-line guidance and a user-initiated external directions link. Keep coordinates out of unrelated requests.

**Separate backend or service work** — authoritative stop order, scheduled arrival windows, a guaranteed cross-day start time, historical rejection explanations beyond available receipts, narrower team permissions, durable offline business forms, routed distance, travel times or turn-by-turn guidance. No such data should be guessed. Keep dashboard, payroll, authentication, permissions and operational form redesign out of 2A.

**Regression checks** — cover cross-site checkout, removal or republishing during a shift, no assignment versus no sites, leave, overnight boundaries, stale GPS, denied permission on return, weak-fix review in both directions, duplicate taps/tabs, lost response, account switching, failed refresh, rejection dismissal and worker/admin embedded mode. Verify form drafts, map hit testing, sheet focus, 320 px RTL and physical Android/iOS installed mode before release.

## Evidence and limits

Local Edge browser, synthetic session and server responses, PIN entered through the real UI, simulated GPS and permissions. All screens use the current components. Offline was exercised after opening the app, with a real browser-offline transition and local save. Rejection used a matching simulated receipt. No production accounts, device approval, persisted server outcomes, live tiles, push delivery or physical devices were tested. External requests and service workers were blocked for isolation. The map overlay is real, its base tiles are absent. Desktop demonstrates a supplied session at a wider viewport, not authorization for desktop worker sign-in. Synthetic dates, names and work items are illustrative. Fixed navigation can cross a full-page capture at the viewport boundary. Separate scrolled views show the obscured content.

Reviewed [worker composition](../../src/components/worker-app.tsx), [shell](../../src/components/field-app.tsx), [workspace](../../src/components/operations.tsx), [schedule](../../src/lib/server/schedule.ts), [home](../../src/lib/server/field.ts), [operations access](../../src/lib/server/operations.ts), [offline design](../../docs/phase2.md), [GPS tests](../../src/components/worker/location-status-card.test.ts), [punch cases](../../src/lib/punch-plan.test.ts) and [queue tests](../../scripts/offline-queue.test.mjs). Browser discovery only. No source edits, migration, build or release.
