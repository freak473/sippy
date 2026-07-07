// End-to-end verification of the service worker's async behavior against a mock
// chrome API: reminder gating, central goal-reached detection via
// storage.onChanged, double-click dedupe, and the morning summary.

import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { makeChrome, settle } from "./mock-chrome.js";
import { BTN, NOTIF } from "../lib/constants.js";
import { dateKey, previousDayKey } from "../lib/hydration.js";

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0);
// The notification/onChanged handlers in background.js use the REAL clock, so
// the reference date must be the actual today (at 10:00, inside default active
// hours) — a hardcoded date would break the day after it was written.
// (Known limitation: a run straddling midnight can flake.)
const REF = new Date();
const NOW = at(REF.getFullYear(), REF.getMonth() + 1, REF.getDate(), 10, 0);
const TODAY = dateKey(NOW);
const YESTERDAY = previousDayKey(TODAY);

let mock;
let bg;
let storage;

before(async () => {
  mock = makeChrome();
  globalThis.chrome = mock.chrome;
  // Import AFTER chrome exists so top-level addListener calls succeed.
  bg = await import("../background.js");
  storage = await import("../lib/storage.js");
});

beforeEach(() => {
  mock.reset();
});

async function onboard(overrides = {}) {
  await storage.setSettings({
    dailyGoalMl: 2000,
    sipSizeMl: 250,
    intervalMin: 30,
    activeStart: "09:00",
    activeEnd: "18:00",
    onboarded: true,
    ...overrides,
  });
  await settle();
  mock.created.length = 0; // ignore any notifications from setup
}

const reminders = () => mock.created.filter((id) => id.startsWith(NOTIF.REMINDER_PREFIX));

test("reminder fires inside active hours when onboarded and unmuted", async () => {
  await onboard();
  await bg.tick(NOW);
  await settle();
  assert.equal(reminders().length, 1);
  const opts = mock.notifications.get(reminders()[0]);
  assert.equal(opts.buttons.length, 2);
  assert.match(opts.buttons[0].title, /Logged 250ml/);
});

test("no reminder before onboarding", async () => {
  await storage.setSettings({ onboarded: false });
  await settle();
  mock.created.length = 0;
  await bg.tick(NOW);
  await settle();
  assert.equal(reminders().length, 0);
});

test("no reminder outside active hours", async () => {
  await onboard();
  await bg.tick(at(2026, 7, 5, 20, 0));
  await settle();
  assert.equal(reminders().length, 0);
});

test("no reminder when muted for today", async () => {
  await onboard();
  await storage.setState({ mutedDate: TODAY });
  await settle();
  mock.created.length = 0;
  await bg.tick(NOW);
  await settle();
  assert.equal(reminders().length, 0);
});

test("a stale mute from yesterday does not suppress today", async () => {
  await onboard();
  await storage.setState({ mutedDate: YESTERDAY });
  await settle();
  mock.created.length = 0;
  await bg.tick(NOW);
  await settle();
  assert.equal(reminders().length, 1);
});

test("Logged button records exactly one sip even on double-click", async () => {
  await onboard();
  const handler = mock.captured.onButtonClicked[0];
  const id = "reminder-777";
  handler(id, BTN.LOG);
  handler(id, BTN.LOG); // rapid second click on the same notification
  await settle();
  assert.equal(await storage.getTodayTotal(NOW), 250);
  assert.ok(mock.cleared.includes(id));
});

test("clicking the reminder notification body logs one sip, deduped", async () => {
  await onboard();
  const handler = mock.captured.onClicked[0];
  const id = "reminder-999";
  handler(id);
  handler(id); // rapid second click on the same notification
  await settle();
  assert.equal(await storage.getTodayTotal(NOW), 250);
  assert.ok(mock.cleared.includes(id));
});

test("clicking the goal or summary notification body records nothing", async () => {
  await onboard();
  const handler = mock.captured.onClicked[0];
  handler(NOTIF.GOAL);
  handler(NOTIF.SUMMARY);
  await settle();
  assert.equal(await storage.getTodayTotal(NOW), 0);
});

test("body click and button click on the same notification count once", async () => {
  await onboard();
  const id = "reminder-1000";
  mock.captured.onClicked[0](id);
  mock.captured.onButtonClicked[0](id, BTN.LOG);
  await settle();
  assert.equal(await storage.getTodayTotal(NOW), 250);
});

test("Skip button records nothing", async () => {
  await onboard();
  const handler = mock.captured.onButtonClicked[0];
  handler("reminder-888", BTN.SKIP);
  await settle();
  assert.equal(await storage.getTodayTotal(NOW), 0);
});

test("goal-reached congrats fires once, then reminders are suppressed", async () => {
  await onboard({ dailyGoalMl: 500, sipSizeMl: 250 });

  await storage.recordSip(250, NOW);
  await settle();
  assert.equal(mock.created.filter((id) => id === NOTIF.GOAL).length, 0);

  await storage.recordSip(250, NOW); // now at 500 -> goal
  await settle();
  assert.equal(mock.created.filter((id) => id === NOTIF.GOAL).length, 1);

  await storage.recordSip(250, NOW); // 750, already congratulated
  await settle();
  assert.equal(mock.created.filter((id) => id === NOTIF.GOAL).length, 1);

  // Reminder is suppressed for the rest of the day.
  mock.created.length = 0;
  await bg.tick(NOW);
  await settle();
  assert.equal(reminders().length, 0);
});

test("lowering the goal below today's intake triggers congrats", async () => {
  await onboard({ dailyGoalMl: 2000, sipSizeMl: 250 });
  await storage.recordSip(250, NOW);
  await storage.recordSip(250, NOW); // 500 total, goal still 2000
  await settle();
  assert.equal(mock.created.filter((id) => id === NOTIF.GOAL).length, 0);

  await storage.setSettings({ dailyGoalMl: 500 }); // now already met
  await settle();
  assert.equal(mock.created.filter((id) => id === NOTIF.GOAL).length, 1);
});

test("morning summary fires once with the right text", async () => {
  await onboard();
  await storage.recordSip(1000, new Date(`${YESTERDAY}T08:00:00`));
  await storage.recordSip(750, new Date(`${YESTERDAY}T09:00:00`));
  await settle();
  mock.created.length = 0;

  await bg.maybeShowMorningSummary(NOW);
  await settle();
  const summaries = mock.created.filter((id) => id === NOTIF.SUMMARY);
  assert.equal(summaries.length, 1);
  assert.equal(mock.notifications.get(NOTIF.SUMMARY).message, "Yesterday: 1.75L of 2L (7 glasses).");

  // Second call same day: no repeat.
  await bg.maybeShowMorningSummary(NOW);
  await settle();
  assert.equal(mock.created.filter((id) => id === NOTIF.SUMMARY).length, 1);
});

test("changing the interval reschedules the alarm", async () => {
  await onboard({ intervalMin: 30 });
  await storage.setSettings({ intervalMin: 60 });
  await settle();
  assert.equal(mock.alarms["hydration-reminder"].periodInMinutes, 60);
});
