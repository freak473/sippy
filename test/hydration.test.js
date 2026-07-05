import { test } from "node:test";
import assert from "node:assert/strict";

import {
  dateKey,
  addDaysToKey,
  previousDayKey,
  sumMl,
  dayTotalMl,
  parseHHMM,
  isValidHHMM,
  minutesOfDay,
  isWithinActiveHours,
  progressFraction,
  isGoalReached,
  litersLabel,
  glassesCount,
  pruneLog,
  summaryText,
  sanitizeSettings,
} from "../lib/hydration.js";
import { DEFAULT_SETTINGS } from "../lib/constants.js";

// Helper: local Date at a given time (month is 1-based here for readability).
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0);

test("dateKey formats local YYYY-MM-DD with zero padding", () => {
  assert.equal(dateKey(at(2026, 7, 5, 23, 59)), "2026-07-05");
  assert.equal(dateKey(at(2026, 1, 9)), "2026-01-09");
});

test("addDaysToKey handles month and year boundaries", () => {
  assert.equal(addDaysToKey("2026-07-05", 1), "2026-07-06");
  assert.equal(addDaysToKey("2026-07-31", 1), "2026-08-01");
  assert.equal(addDaysToKey("2026-01-01", -1), "2025-12-31");
  assert.equal(addDaysToKey("2026-03-01", -1), "2026-02-28");
  assert.equal(previousDayKey("2026-07-05"), "2026-07-04");
});

test("sumMl tolerates missing and malformed entries", () => {
  assert.equal(sumMl([{ ml: 250 }, { ml: 250 }]), 500);
  assert.equal(sumMl([]), 0);
  assert.equal(sumMl(undefined), 0);
  assert.equal(sumMl([{ ml: "x" }, { ml: -100 }, { ml: 250 }, {}]), 250);
  assert.equal(dayTotalMl({ "2026-07-05": [{ ml: 250 }] }, "2026-07-05"), 250);
  assert.equal(dayTotalMl({}, "2026-07-05"), 0);
});

test("parseHHMM / isValidHHMM", () => {
  assert.equal(parseHHMM("09:00"), 540);
  assert.equal(parseHHMM("18:30"), 1110);
  assert.equal(parseHHMM("00:00"), 0);
  assert.equal(parseHHMM("23:59"), 1439);
  assert.equal(parseHHMM("24:00"), null);
  assert.equal(parseHHMM("9:5"), null);
  assert.equal(parseHHMM("garbage"), null);
  assert.equal(parseHHMM(null), null);
  assert.equal(isValidHHMM("09:00"), true);
  assert.equal(isValidHHMM("99:99"), false);
});

test("minutesOfDay", () => {
  assert.equal(minutesOfDay(at(2026, 7, 5, 9, 30)), 570);
  assert.equal(minutesOfDay(at(2026, 7, 5, 0, 0)), 0);
});

test("isWithinActiveHours: normal window is start-inclusive, end-exclusive", () => {
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 9, 0), "09:00", "18:00"), true);
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 8, 59), "09:00", "18:00"), false);
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 17, 59), "09:00", "18:00"), true);
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 18, 0), "09:00", "18:00"), false);
});

test("isWithinActiveHours: overnight window wraps midnight", () => {
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 23, 0), "22:00", "06:00"), true);
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 3, 0), "22:00", "06:00"), true);
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 12, 0), "22:00", "06:00"), false);
});

test("isWithinActiveHours: fails open on malformed bounds, equal = always", () => {
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 3, 0), "bad", "18:00"), true);
  assert.equal(isWithinActiveHours(at(2026, 7, 5, 3, 0), "09:00", "09:00"), true);
});

test("progressFraction clamps and guards zero goal", () => {
  assert.equal(progressFraction(1000, 2000), 0.5);
  assert.equal(progressFraction(3000, 2000), 1);
  assert.equal(progressFraction(-5, 2000), 0);
  assert.equal(progressFraction(500, 0), 0);
});

test("isGoalReached", () => {
  assert.equal(isGoalReached(2000, 2000), true);
  assert.equal(isGoalReached(1999, 2000), false);
  assert.equal(isGoalReached(100, 0), false);
});

test("litersLabel trims trailing zeros", () => {
  assert.equal(litersLabel(2000), "2L");
  assert.equal(litersLabel(1750), "1.75L");
  assert.equal(litersLabel(1200), "1.2L");
  assert.equal(litersLabel(250), "0.25L");
  assert.equal(litersLabel(0), "0L");
});

test("glassesCount rounds against sip size", () => {
  assert.equal(glassesCount(1750, 250), 7);
  assert.equal(glassesCount(2000, 250), 8);
  assert.equal(glassesCount(600, 250), 2); // 2.4 -> 2
  assert.equal(glassesCount(500, 0), 0);
});

test("pruneLog keeps only the retention window (inclusive of today)", () => {
  const today = "2026-07-05";
  const log = {
    "2026-07-05": [{ ml: 250 }],
    "2026-06-06": [{ ml: 250 }], // exactly 30 days back (keep, keepDays=30)
    "2026-06-05": [{ ml: 250 }], // 31 days back (drop)
    "2026-05-01": [{ ml: 250 }], // way old (drop)
  };
  const pruned = pruneLog(log, today, 30);
  assert.deepEqual(Object.keys(pruned).sort(), ["2026-06-06", "2026-07-05"]);
  assert.deepEqual(pruneLog(null, today), {});
});

test("summaryText matches the PRD example", () => {
  assert.equal(summaryText(1750, 2000, 250), "Yesterday: 1.75L of 2L (7 glasses).");
});

test("sanitizeSettings clamps numbers and rejects bad times", () => {
  const s = sanitizeSettings(
    {
      dailyGoalMl: 999999,
      sipSizeMl: 1,
      intervalMin: 5, // any interval >= 1 minute is allowed
      activeStart: "nope",
      activeEnd: "18:00",
      onboarded: true,
    },
    DEFAULT_SETTINGS
  );
  assert.equal(s.dailyGoalMl, 8000); // clamped to max
  assert.equal(s.sipSizeMl, 50); // clamped to min
  assert.equal(s.intervalMin, 5); // kept as-is
  assert.equal(s.activeStart, DEFAULT_SETTINGS.activeStart); // fell back
  assert.equal(s.activeEnd, "18:00");
  assert.equal(s.onboarded, true);
});

test("sanitizeSettings floors the interval at 1 minute", () => {
  const s = sanitizeSettings({ intervalMin: 0 }, DEFAULT_SETTINGS);
  assert.equal(s.intervalMin, 1);
  const neg = sanitizeSettings({ intervalMin: -10 }, DEFAULT_SETTINGS);
  assert.equal(neg.intervalMin, 1);
});

test("sanitizeSettings falls back cleanly on non-object input", () => {
  const s = sanitizeSettings(undefined, DEFAULT_SETTINGS);
  assert.deepEqual(s, { ...DEFAULT_SETTINGS });
});
