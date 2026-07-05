// Popup controller. Reads/writes chrome.storage.local via lib/storage and never
// creates notifications itself — goal-reached congrats are the service worker's
// job (fired centrally on log changes). This file only orchestrates the three
// views (onboarding / dashboard / settings).

import { NOTIFICATION_SETTINGS_URL } from "../lib/constants.js";
import {
  dateKey,
  previousDayKey,
  sumMl,
  progressFraction,
  isGoalReached,
  litersLabel,
} from "../lib/hydration.js";
import {
  getSettings,
  setSettings,
  getState,
  setState,
  getLog,
  getTodayTotal,
  recordSip,
} from "../lib/storage.js";

const $ = (id) => document.getElementById(id);

const RING_RADIUS = 52;
const RING_CIRC = 2 * Math.PI * RING_RADIUS;

const views = {
  onboarding: $("view-onboarding"),
  dashboard: $("view-dashboard"),
  settings: $("view-settings"),
};

function showView(name) {
  for (const [key, el] of Object.entries(views)) {
    el.classList.toggle("hidden", key !== name);
  }
}

// ---------------------------------------------------------------------------
// Notification permission banner
// ---------------------------------------------------------------------------

function getPermissionLevel() {
  return new Promise((resolve) => {
    try {
      chrome.notifications.getPermissionLevel((level) => resolve(level));
    } catch {
      resolve("granted");
    }
  });
}

async function refreshPermissionBanner() {
  const level = await getPermissionLevel();
  $("permission-banner").classList.toggle("hidden", level !== "denied");
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

async function renderDashboard() {
  const now = new Date();
  const [settings, state, log, total] = await Promise.all([
    getSettings(),
    getState(),
    getLog(),
    getTodayTotal(now),
  ]);

  const goal = settings.dailyGoalMl;
  const fraction = progressFraction(total, goal);
  const reached = isGoalReached(total, goal);

  // Ring
  const ring = $("ring-progress");
  ring.style.strokeDasharray = String(RING_CIRC);
  ring.style.strokeDashoffset = String(RING_CIRC * (1 - fraction));
  ring.classList.toggle("complete", reached);

  $("ring-value").textContent = litersLabel(total);
  $("ring-goal").textContent = `of ${litersLabel(goal)}`;

  // Quick-log label reflects the configured sip size.
  $("quick-log").textContent = `+${settings.sipSizeMl}ml`;

  // Yesterday line
  const yTotal = sumMl(log[previousDayKey(dateKey(now))]);
  $("yesterday-line").textContent =
    yTotal > 0 ? `Yesterday: ${litersLabel(yTotal)}` : "Yesterday: no water logged";

  // Status line (goal reached / muted)
  const status = $("status-line");
  const today = dateKey(now);
  if (reached) {
    status.textContent = "🎉 Goal reached — nice work!";
    status.classList.remove("hidden");
    status.classList.add("good");
  } else if (state.mutedDate === today) {
    status.textContent = "🔕 Reminders muted for today";
    status.classList.remove("hidden");
    status.classList.remove("good");
  } else {
    status.classList.add("hidden");
  }

  await refreshPermissionBanner();
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

async function populateSettings() {
  const [settings, state] = await Promise.all([getSettings(), getState()]);
  $("set-goal").value = settings.dailyGoalMl / 1000;
  $("set-sip").value = settings.sipSizeMl;
  $("set-interval").value = settings.intervalMin;
  $("set-start").value = settings.activeStart;
  $("set-end").value = settings.activeEnd;
  $("set-mute").checked = state.mutedDate === dateKey(new Date());
  $("settings-error").classList.add("hidden");
}

async function saveSettings(event) {
  event.preventDefault();
  const goalL = parseFloat($("set-goal").value);
  const err = $("settings-error");

  if (!Number.isFinite(goalL) || goalL <= 0) {
    err.textContent = "Please enter a daily goal greater than 0.";
    err.classList.remove("hidden");
    return;
  }

  await setSettings({
    dailyGoalMl: Math.round(goalL * 1000),
    sipSizeMl: parseInt($("set-sip").value, 10),
    intervalMin: parseInt($("set-interval").value, 10),
    activeStart: $("set-start").value,
    activeEnd: $("set-end").value,
  });

  const today = dateKey(new Date());
  const state = await getState();
  const wantMute = $("set-mute").checked;
  if (wantMute && state.mutedDate !== today) {
    await setState({ mutedDate: today });
  } else if (!wantMute && state.mutedDate === today) {
    await setState({ mutedDate: null });
  }

  showView("dashboard");
  await renderDashboard();
}

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------

async function finishOnboarding(event) {
  event.preventDefault();
  const goalL = parseFloat($("ob-goal").value) || 2;
  await setSettings({
    dailyGoalMl: Math.round(goalL * 1000),
    intervalMin: parseInt($("ob-interval").value, 10),
    activeStart: $("ob-start").value,
    activeEnd: $("ob-end").value,
    onboarded: true,
  });
  showView("dashboard");
  await renderDashboard();
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

function wireEvents() {
  $("onboarding-form").addEventListener("submit", finishOnboarding);
  $("settings-form").addEventListener("submit", saveSettings);
  $("quick-log").addEventListener("click", async () => {
    const { sipSizeMl } = await getSettings();
    await recordSip(sipSizeMl);
    await renderDashboard();
  });
  $("open-settings").addEventListener("click", async () => {
    await populateSettings();
    showView("settings");
  });
  $("back-to-dashboard").addEventListener("click", async () => {
    showView("dashboard");
    await renderDashboard();
  });
  $("enable-notifications").addEventListener("click", async () => {
    try {
      // Works in Chrome; tabs.create only rejects javascript: URLs there.
      await chrome.tabs.create({ url: NOTIFICATION_SETTINGS_URL });
    } catch {
      // Other Chromium browsers (e.g. Edge uses edge://settings) may refuse
      // the chrome:// URL — fall back to written instructions.
      const banner = $("permission-banner");
      banner.firstElementChild.textContent =
        "Open your browser's Settings → Privacy → Site settings → Notifications to re-enable.";
      $("enable-notifications").classList.add("hidden");
    }
  });
}

async function init() {
  wireEvents();
  const params = new URLSearchParams(location.search);
  const settings = await getSettings();
  if (!settings.onboarded || params.get("onboarding") === "1") {
    showView("onboarding");
    $("ob-goal").value = settings.dailyGoalMl / 1000;
    $("ob-interval").value = settings.intervalMin;
    $("ob-start").value = settings.activeStart;
    $("ob-end").value = settings.activeEnd;
    await refreshPermissionBanner();
  } else {
    showView("dashboard");
    await renderDashboard();
  }
}

init();
