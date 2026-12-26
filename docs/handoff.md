# FieldOps project handoff

The approved sign-in is implemented. The local worker branch includes [attendance reliability and Phase 2B Tasks](worker-reliability.md). Phase 2A captures remain the pre-redesign baseline. Start with the [worker report](../artifacts/worker-before-redesign/discovery.md) and the [project instructions](../AGENTS.md). The [interactive gallery](../artifacts/worker-before-redesign/index.html) opens locally after checkout. The links below work directly on GitHub.

## Project notes

- [gps-pwa-vs-native-android.md](gps-pwa-vs-native-android.md)
- [phase0-data.md](phase0-data.md)
- [phase0-product.md](phase0-product.md)
- [phase0-pwa.md](phase0-pwa.md)
- [phase0-verification.md](phase0-verification.md)
- [phase0.md](phase0.md)
- [phase1.md](phase1.md)
- [phase2.md](phase2.md)
- [saas-overhaul-plan.md](saas-overhaul-plan.md)

[Project guides](../.agents/skills) · [Approved sign-in assets](../public/auth) · [Original design references](design-references)

## Sign-in screenshots

- 320 px · [en-light](../artifacts/auth-qa/320-en-light.png) · [en-dark](../artifacts/auth-qa/320-en-dark.png) · [ar-light](../artifacts/auth-qa/320-ar-light.png) · [ar-dark](../artifacts/auth-qa/320-ar-dark.png)
- 360 px · [en-light](../artifacts/auth-qa/360-en-light.png) · [en-dark](../artifacts/auth-qa/360-en-dark.png) · [ar-light](../artifacts/auth-qa/360-ar-light.png) · [ar-dark](../artifacts/auth-qa/360-ar-dark.png)
- 390 px · [en-light](../artifacts/auth-qa/390-en-light.png) · [en-dark](../artifacts/auth-qa/390-en-dark.png) · [ar-light](../artifacts/auth-qa/390-ar-light.png) · [ar-dark](../artifacts/auth-qa/390-ar-dark.png)
- 430 px · [en-light](../artifacts/auth-qa/430-en-light.png) · [en-dark](../artifacts/auth-qa/430-en-dark.png) · [ar-light](../artifacts/auth-qa/430-ar-light.png) · [ar-dark](../artifacts/auth-qa/430-ar-dark.png)
- 768 px · [en-light](../artifacts/auth-qa/768-en-light.png) · [en-dark](../artifacts/auth-qa/768-en-dark.png) · [ar-light](../artifacts/auth-qa/768-ar-light.png) · [ar-dark](../artifacts/auth-qa/768-ar-dark.png)
- 844 px · [en-light](../artifacts/auth-qa/844-en-light.png) · [en-dark](../artifacts/auth-qa/844-en-dark.png) · [ar-light](../artifacts/auth-qa/844-ar-light.png) · [ar-dark](../artifacts/auth-qa/844-ar-dark.png)
- 1366 px · [en-light](../artifacts/auth-qa/1366-en-light.png) · [en-dark](../artifacts/auth-qa/1366-en-dark.png) · [ar-light](../artifacts/auth-qa/1366-ar-light.png) · [ar-dark](../artifacts/auth-qa/1366-ar-dark.png)
- 1440 px · [en-light](../artifacts/auth-qa/1440-en-light.png) · [en-dark](../artifacts/auth-qa/1440-en-dark.png) · [ar-light](../artifacts/auth-qa/1440-ar-light.png) · [ar-dark](../artifacts/auth-qa/1440-ar-dark.png)
- 1920 px · [en-light](../artifacts/auth-qa/1920-en-light.png) · [en-dark](../artifacts/auth-qa/1920-en-dark.png) · [ar-light](../artifacts/auth-qa/1920-ar-light.png) · [ar-dark](../artifacts/auth-qa/1920-ar-dark.png)

[Missing artwork fallback](../artifacts/auth-qa/fallback.png) · [Earlier previews and loading screens](../artifacts)

## Worker screenshots

Synthetic records and simulated GPS. External map tiles were blocked. See the report for the simulated session, offline exercise and test limitations.

### Today and site choice

- [Before check-in · initial view](../artifacts/worker-before-redesign/inside-fold.png)
- [Inside geofence · full page](../artifacts/worker-before-redesign/inside.png)
- [Two assigned sites · nearest differs](../artifacts/worker-before-redesign/multiple.png)
- [Two sites · first screen](../artifacts/worker-before-redesign/multiple-fold.png)
- [Change site sheet](../artifacts/worker-before-redesign/picker.png)
- [Map after scrolling](../artifacts/worker-before-redesign/map.png)
- [No assignment · active site available](../artifacts/worker-before-redesign/unassigned.png)
- [No active site](../artifacts/worker-before-redesign/empty.png)
- [Latest announcement and survey](../artifacts/worker-before-redesign/feed.png)

### Location and attendance

- [Permission not requested](../artifacts/worker-before-redesign/prompt.png)
- [Already denied · stuck locating](../artifacts/worker-before-redesign/denied.png)
- [Denied during acquisition](../artifacts/worker-before-redesign/refused.png)
- [Acquiring a fix](../artifacts/worker-before-redesign/acquiring.png)
- [No fix after 45 seconds](../artifacts/worker-before-redesign/timeout.png)
- [Outside geofence](../artifacts/worker-before-redesign/outside.png)
- [Improving a weak fix](../artifacts/worker-before-redesign/refining.png)
- [Weak GPS · settled](../artifacts/worker-before-redesign/weak.png)
- [Manual review form](../artifacts/worker-before-redesign/request.png)
- [Check-in awaiting review](../artifacts/worker-before-redesign/review.png)
- [Check-out awaiting review](../artifacts/worker-before-redesign/waiting.png)
- [Shift in progress](../artifacts/worker-before-redesign/active.png)
- [After check-out](../artifacts/worker-before-redesign/finished.png)
- [Saved in IndexedDB · browser offline](../artifacts/worker-before-redesign/offline-result.png)
- [Simulated rejection · site unavailable](../artifacts/worker-before-redesign/rejected-result.png)

### Tasks and assignments

- [Work orders and leave](../artifacts/worker-before-redesign/tasks.png)
- [Leave and team · scrolled](../artifacts/worker-before-redesign/leave.png)
- [Order board](../artifacts/worker-before-redesign/board.png)
- [Update an order](../artifacts/worker-before-redesign/update.png)
- [Site overview](../artifacts/worker-before-redesign/overview.png)
- [BOQ and progress](../artifacts/worker-before-redesign/items.png)
- [Update quantities](../artifacts/worker-before-redesign/quantity.png)
- [Site blockers](../artifacts/worker-before-redesign/blocks.png)
- [Raise blocker](../artifacts/worker-before-redesign/raise.png)
- [Resolve or escalate](../artifacts/worker-before-redesign/resolve.png)
- [Site team](../artifacts/worker-before-redesign/team.png)
- [Photos and reports](../artifacts/worker-before-redesign/photos.png)

### Reports, expenses and account

- [Returned daily report](../artifacts/worker-before-redesign/reports.png)
- [Daily report form](../artifacts/worker-before-redesign/new-report.png)
- [Print view](../artifacts/worker-before-redesign/document.png)
- [Other field reports](../artifacts/worker-before-redesign/other.png)
- [Site issue](../artifacts/worker-before-redesign/issue.png)
- [Submitted expense](../artifacts/worker-before-redesign/expenses.png)
- [New expense](../artifacts/worker-before-redesign/new-expense.png)
- [Profile and alerts](../artifacts/worker-before-redesign/account.png)
- [Expanded attendance history](../artifacts/worker-before-redesign/history.png)
- [Notification bell](../artifacts/worker-before-redesign/alerts.png)

### Access and device

- [PIN setup](../artifacts/worker-before-redesign/pin.png)
- [PIN unlock](../artifacts/worker-before-redesign/unlock.png)
- [Account pending](../artifacts/worker-before-redesign/inactive.png)
- [Device pending](../artifacts/worker-before-redesign/device.png)

### Arabic light and other sizes

- [Arabic · initial view](../artifacts/worker-before-redesign/arabic-fold.png)
- [Arabic · full Today](../artifacts/worker-before-redesign/arabic.png)
- [المهام](../artifacts/worker-before-redesign/ar-tasks.png)
- [التقارير](../artifacts/worker-before-redesign/ar-reports.png)
- [المصروفات](../artifacts/worker-before-redesign/ar-expenses.png)
- [حسابي](../artifacts/worker-before-redesign/ar-account.png)
- [320 × 568 · initial view](../artifacts/worker-before-redesign/small-fold.png)
- [Small phone · full Today](../artifacts/worker-before-redesign/small.png)
- [1440 × 900 · session fixture](../artifacts/worker-before-redesign/desktop-fold.png)
- [Desktop · full Today](../artifacts/worker-before-redesign/desktop.png)
