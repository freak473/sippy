# Sippy — Water Reminder (Chrome Extension)

Gentle water reminders during your work hours, with one-click logging. Everything
stays on your device in `chrome.storage.local` — no accounts, no backend, no
network calls.

## Features

- **Reminder loop** — a notification every _N_ minutes (default 30) during your
  active hours (default 09:00–18:00). **Click it** (or the **Logged 250ml ✓**
  button) to log a sip; **Skip** or ignore it to log nothing.
- **Goal tracking** — a progress ring in the popup (today vs. your daily goal,
  default 2L). Reach your goal and reminders stop for the day with a 🎉.
- **Quick-log** — a `+250ml` button in the popup for drinks outside a reminder.
- **Morning summary** — once a day: "Yesterday: 1.75L of 2L (7 glasses)."
- **Settings** — daily goal, sip size, reminder interval (1–240 min), active
  hours, and "mute for today".
- **Private by design** — only 30 days of daily totals are kept locally, then pruned.

## Install (load unpacked)

1. Open `chrome://extensions`.
2. Toggle **Developer mode** (top-right).
3. Click **Load unpacked** and select this `sippy/` folder.
4. The onboarding tab opens — set your goal, interval, and active hours, then
   **Start**. Keep Chrome notifications enabled so reminders can reach you.

Works in Chrome and Edge. A Firefox port may follow.

## Limitations (v1)

- Reminders only fire while **Chrome is running** (a service-worker/`chrome.alarms`
  limitation). A companion phone app is the eventual answer for always-on nudging.
- If notifications are disabled at the OS/Chrome level, the popup shows a banner
  with a link to re-enable them.

## Project structure

```
manifest.json          MV3 manifest (permissions: alarms, notifications, storage)
background.js          Service worker: reminder loop, notifications, day rollover
popup/                 Popup UI (onboarding + dashboard + settings)
lib/
  constants.js         Defaults, storage keys, notification/alarm ids
  hydration.js         Pure logic (no chrome.*) — unit tested
  storage.js           chrome.storage.local wrapper
icons/                 Droplet icons + reproducible generator
test/                  node --test suites (pure logic + mock-chrome integration)
docs/                  Design spec
```

## Development

```bash
node --test              # run all tests (16 unit + 12 integration)
npm test                 # same
python3 icons/generate_icons.py   # regenerate the droplet icons
```

- `lib/hydration.js` is pure and has no `chrome.*` dependency, so it runs and
  tests under plain Node.
- `test/mock-chrome.js` provides an in-memory `chrome` mock so `background.js`'s
  async behavior (reminders, goal detection, dedupe, summary) is verified without
  a browser.

No build step — the folder loads as-is.
