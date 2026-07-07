// Service worker (MV3, ES module). Owns every chrome.alarms / chrome.notifications
// side effect. Event listeners are registered at the top level synchronously so
// they are present whenever Chrome wakes the worker for an event.

import {
  ALARM_NAME,
  NOTIF,
  BTN,
  ICON,
} from "./lib/constants.js";
import {
  dateKey,
  previousDayKey,
  sumMl,
  isWithinActiveHours,
  isGoalReached,
  litersLabel,
  summaryText,
} from "./lib/hydration.js";
import {
  getSettings,
  getState,
  setState,
  getLog,
  recordSip,
  pruneOldDays,
} from "./lib/storage.js";

// ---------------------------------------------------------------------------
// Alarm scheduling
// ---------------------------------------------------------------------------

export async function ensureAlarm() {
  const { intervalMin } = await getSettings();
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (existing && existing.periodInMinutes === intervalMin) return;
  chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: intervalMin,
    delayInMinutes: intervalMin,
  });
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

function fireReminder(settings) {
  const id = `${NOTIF.REMINDER_PREFIX}-${Date.now()}`;
  chrome.notifications.create(id, {
    type: "basic",
    iconUrl: ICON,
    title: "Time for a sip 💧",
    message: `Click to log ${settings.sipSizeMl}ml toward your ${litersLabel(
      settings.dailyGoalMl
    )} goal.`,
    buttons: [{ title: `Logged ${settings.sipSizeMl}ml ✓` }, { title: "Skip" }],
    priority: 1,
    requireInteraction: false,
  });
}

function fireGoalReached(settings) {
  chrome.notifications.create(NOTIF.GOAL, {
    type: "basic",
    iconUrl: ICON,
    title: "Goal reached 🎉",
    message: `${litersLabel(settings.dailyGoalMl)} done — you're hydrated!`,
    priority: 2,
    requireInteraction: false,
  });
}

function fireSummary(text) {
  chrome.notifications.create(NOTIF.SUMMARY, {
    type: "basic",
    iconUrl: ICON,
    title: "Yesterday's hydration",
    message: text,
    priority: 0,
    requireInteraction: false,
  });
}

// ---------------------------------------------------------------------------
// Core checks
// ---------------------------------------------------------------------------

/** Fire the once-per-day morning summary if it hasn't shown today yet. */
export async function maybeShowMorningSummary(now = new Date()) {
  const today = dateKey(now);
  const state = await getState();
  if (state.lastSummaryDate === today) return;

  const [settings, log] = await Promise.all([getSettings(), getLog()]);
  const yesterday = sumMl(log[previousDayKey(today)]);

  // Always claim the day so we only ever attempt once; only *show* if there is
  // something worth reporting.
  await setState({ lastSummaryDate: today });
  if (yesterday > 0) {
    fireSummary(summaryText(yesterday, settings.dailyGoalMl, settings.sipSizeMl));
  }
}

/** Fire the congrats notification the first time today's total crosses goal. */
export async function checkGoalReached(now = new Date()) {
  const today = dateKey(now);
  const [settings, state, log] = await Promise.all([
    getSettings(),
    getState(),
    getLog(),
  ]);
  const total = sumMl(log[today]);
  if (isGoalReached(total, settings.dailyGoalMl) && state.goalReachedDate !== today) {
    await setState({ goalReachedDate: today });
    fireGoalReached(settings);
  }
}

/** Decide whether a reminder should fire right now, and fire it if so. */
export async function tick(now = new Date()) {
  await maybeShowMorningSummary(now);
  await pruneOldDays(now);

  const today = dateKey(now);
  const [settings, state, log] = await Promise.all([
    getSettings(),
    getState(),
    getLog(),
  ]);

  if (!settings.onboarded) return;
  if (state.mutedDate === today) return;
  if (state.goalReachedDate === today) return;
  if (!isWithinActiveHours(now, settings.activeStart, settings.activeEnd)) return;

  // If goal is already met but the flag wasn't set yet, let the goal path handle it.
  if (isGoalReached(sumMl(log[today]), settings.dailyGoalMl)) {
    await checkGoalReached(now);
    return;
  }

  fireReminder(settings);
}

// ---------------------------------------------------------------------------
// Event wiring (top-level, synchronous)
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  await ensureAlarm();
  if (details.reason === "install") {
    const { onboarded } = await getSettings();
    if (!onboarded) {
      chrome.tabs.create({ url: chrome.runtime.getURL("popup/popup.html?onboarding=1") });
    }
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  await maybeShowMorningSummary();
  await pruneOldDays();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  tick();
});

// React to changes made by the popup (interval reschedule) and any log write
// (central goal-reached detection, covering both button and quick-log paths).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.settings) {
    const oldI = changes.settings.oldValue && changes.settings.oldValue.intervalMin;
    const newI = changes.settings.newValue && changes.settings.newValue.intervalMin;
    if (oldI !== newI) ensureAlarm();
    // A mid-day goal change can put today's total at/over the new goal.
    checkGoalReached();
  }
  if (changes.log) {
    checkGoalReached();
  }
});

// Same-session dedupe for rapid repeat clicks (body or button) on one
// notification. The worker is single-threaded and events are queued, so a
// synchronous check before any await reliably counts each notification once.
// Clearing the notification prevents any further clicks.
const handledClicks = new Set();

/** Log one sip for a reminder notification, at most once per notification. */
function logSipOnce(notifId) {
  if (handledClicks.has(notifId)) return;
  handledClicks.add(notifId);
  getSettings().then((settings) => recordSip(settings.sipSizeMl));
}

chrome.notifications.onButtonClicked.addListener((notifId, buttonIndex) => {
  if (!notifId.startsWith(NOTIF.REMINDER_PREFIX)) return;
  chrome.notifications.clear(notifId);
  if (buttonIndex === BTN.LOG) {
    logSipOnce(notifId);
  }
});

// Clicking the reminder body logs a sip too — same one-click intent as the
// "Logged" button, and macOS tucks buttons behind a hover. Other notification
// bodies (goal, summary) just dismiss.
chrome.notifications.onClicked.addListener((notifId) => {
  chrome.notifications.clear(notifId);
  if (notifId.startsWith(NOTIF.REMINDER_PREFIX)) {
    logSipOnce(notifId);
  }
});
