// Shared constants and defaults. No chrome.* access here so this module can be
// imported from the service worker, the popup, and (indirectly) unit tests.

export const DEFAULT_SETTINGS = Object.freeze({
  dailyGoalMl: 2000,
  sipSizeMl: 250,
  intervalMin: 30,
  activeStart: "09:00",
  activeEnd: "18:00",
  onboarded: false,
});

export const DEFAULT_STATE = Object.freeze({
  mutedDate: null,        // "YYYY-MM-DD" the user muted reminders for
  goalReachedDate: null,  // "YYYY-MM-DD" the goal was reached on (suppress reminders)
  lastSummaryDate: null,  // "YYYY-MM-DD" the morning summary last fired for
});

export const KEEP_DAYS = 30;

// Bounds for user-editable numbers (keep the UI and storage honest).
// Interval floor is 1 minute — chrome.alarms can't reliably go below that.
export const LIMITS = Object.freeze({
  goalMl: { min: 250, max: 8000 },
  sipMl: { min: 50, max: 2000 },
  intervalMin: { min: 1, max: 240 },
});

export const ALARM_NAME = "hydration-reminder";

export const NOTIF = Object.freeze({
  REMINDER_PREFIX: "reminder", // reminder ids are `reminder-<timestamp>`
  GOAL: "goal-reached",
  SUMMARY: "morning-summary",
});

// Notification button indexes (order matters — matches buttons array below).
export const BTN = Object.freeze({ LOG: 0, SKIP: 1 });

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: "settings",
  LOG: "log",
  STATE: "state",
});

export const ICON = "icons/icon-128.png";

// URL for the popup to deep-link the user to Chrome's notification settings.
export const NOTIFICATION_SETTINGS_URL = "chrome://settings/content/notifications";
