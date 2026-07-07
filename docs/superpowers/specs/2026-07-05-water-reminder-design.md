# Water Reminder ("Sippy") — Design Spec

**Date:** 2026-07-05
**Status:** Approved for build (v1)
**Source of truth:** PRD (Water Reminder — Chrome Extension PRD v1)

## 1. Summary

A Manifest V3 Chrome extension that nudges corporate desk workers to drink water
during work hours and makes logging a sip one click. All state lives in
`chrome.storage.local`; there is no backend. Success metric: a user logs water
3+ times/day in their second week.

## 2. Locked technical decisions

| Decision | Choice | Why |
|---|---|---|
| Manifest | **MV3** | Required for new Chrome Web Store submissions. |
| UI stack | **Vanilla HTML/CSS/JS** | No build step; load-unpacked works as-is; trivial for corporate IT to audit. |
| Modules | **ES modules** (`type: "module"` SW + `<script type=module>`) | Share pure logic between popup and service worker without a bundler. |
| Storage | `chrome.storage.local` only | PRD: no backend, no sync. |
| Tests | `node --test` over the pure logic module | Fast, deterministic, no Chrome needed. |

## 3. Architecture

```
sippy/
  manifest.json            MV3: permissions alarms, notifications, storage
  background.js            Service worker (module): reminder loop, notifications, rollover
  popup/
    popup.html             Onboarding + dashboard + settings views (one file, JS toggles)
    popup.css
    popup.js
  lib/
    constants.js           Defaults, storage keys, alarm/notification ids
    hydration.js           PURE logic (no chrome.*) — fully unit-tested
    storage.js             Thin async wrapper over chrome.storage.local
  icons/                   16/48/128 png droplet (generated, reproducible)
  test/hydration.test.js   node --test unit tests for hydration.js
```

**Separation of concerns:** `hydration.js` has zero `chrome.*` dependencies so it
is unit-testable in Node. `storage.js` is the only module that touches
`chrome.storage`. `background.js` owns all `chrome.alarms`/`chrome.notifications`
side effects. The popup never creates notifications; it only reads/writes storage.

## 4. Data model (`chrome.storage.local`)

- `settings`: `{ dailyGoalMl, sipSizeMl, intervalMin, activeStart, activeEnd, onboarded }`
  - defaults: 2000ml, 250ml, 30min, "09:00", "18:00", false
- `log`: `{ "YYYY-MM-DD": [ { ts, ml }, ... ] }` — per-day entries, pruned to 30 days
- `state`: `{ mutedDate, goalReachedDate, lastSummaryDate }` — date-stamped flags
  reset implicitly by comparing against today's key.

## 5. Behavior

### Reminder loop
- One recurring `chrome.alarms` alarm every `intervalMin`.
- On each tick: run morning-summary check, then fire a reminder **only if**
  onboarded AND within active hours AND not muted today AND goal not reached today.
- Notification: title "Time for a sip 💧", buttons `[Logged {sip}ml ✓, Skip]`.
- **Logged** or a **click on the notification body** → `recordSip(sipSizeMl)`,
  deduped per notification (2026-07-06 change: body-click logs, since macOS
  hides action buttons behind a hover). **Skip / ignore** → nothing.

### Goal reached
- Detected centrally: `storage.onChanged` on `log` recomputes today's total. When
  it first crosses the goal (`goalReachedDate !== today`), fire a congrats
  notification and set `goalReachedDate = today`, suppressing reminders till
  tomorrow. This covers BOTH notification-button logs and popup quick-logs via one
  code path.

### Popup
- Progress ring (SVG) today vs goal; quick-log (+sip); yesterday line; settings
  (goal, interval 1–240min, active hours, sip size, mute-for-today); onboarding on first
  run; permission-denied banner via `chrome.notifications.getPermissionLevel`.

### Morning summary
- On `onStartup` and on each alarm tick: if `lastSummaryDate !== today` and
  yesterday had water, fire one summary "Yesterday: 1.75L of 2L (7 glasses)."; set
  `lastSummaryDate = today`. Once-per-day; covers the never-closed-Chrome case.

### First run
- `onInstalled(install)`: seed defaults, create alarm, open
  `popup/popup.html` in a tab showing the onboarding view (goal, interval, active
  hours, Start) with a one-line notification rationale.

## 6. Edge cases (from PRD)
- Chrome closed → no reminders (documented limitation).
- Notifications disabled → `getPermissionLevel() === "denied"` → popup banner + link
  to `chrome://settings/content/notifications`.
- Multiple "yes" on one notification → synchronous in-memory guard + clear the
  notification → counts once.
- Goal changed mid-day → progress and goal-reached recompute against new goal.

## 7. Non-goals (v1)
No accounts, sync, streaks, mobile/watch, smart scheduling, or hydration science.

## 8. Testing
`hydration.js` unit tests cover: day-key/rollover math, active-hours (incl.
boundaries and overnight windows), goal fraction/threshold, liters formatting,
glasses count, 30-day pruning, summary text, and settings sanitization. Extension
side effects verified by loading unpacked in Chrome.
