---
name: fieldops-mobile
description: Investigate FieldOps PWA install, GPS, offline attendance, media and updates.
---

# fieldops-mobile

Follow docs/phase0-pwa.md from worker-app.tsx through gps-acquisition.ts, offline-queue.ts and checkin-engine.ts. Track the same event across a dropped response, reload, expiry and account change. Compare timestamps and committed rows. Use synthetic device data only.

Compare public/sw.js with registration, install middleware and manifest output. Check cold and warm launches, old caches, camera interruption and permission recovery on Chrome Android and Safari iOS. Separate emulation from device results. Keep native work deferred.
