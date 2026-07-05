// Pure hydration logic. NO chrome.* access, NO I/O — everything here is a pure
// function of its inputs so it can be unit-tested under Node and reused by both
// the popup and the service worker. Dates are passed in explicitly (never read
// from a global clock) so tests are deterministic.

import { MIN_INTERVAL_MIN, KEEP_DAYS, LIMITS } from "./constants.js";

const pad2 = (n) => String(n).padStart(2, "0");

/** Local calendar-day key "YYYY-MM-DD" for a Date. */
export function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Shift a "YYYY-MM-DD" key by `delta` days and return the new key.
 * Uses local noon to stay clear of DST midnight edges.
 */
export function addDaysToKey(key, delta) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d + delta, 12, 0, 0, 0);
  return dateKey(dt);
}

export function previousDayKey(key) {
  return addDaysToKey(key, -1);
}

/** Sum the ml of a day's entries. Tolerates missing/garbage entries. */
export function sumMl(entries) {
  if (!Array.isArray(entries)) return 0;
  return entries.reduce((acc, e) => {
    const ml = Number(e && e.ml);
    return acc + (Number.isFinite(ml) && ml > 0 ? ml : 0);
  }, 0);
}

/** Total ml logged for a given day key. */
export function dayTotalMl(log, key) {
  return sumMl(log && log[key]);
}

/** Parse "HH:MM" to minutes-of-day, or null if malformed. */
export function parseHHMM(s) {
  if (typeof s !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function isValidHHMM(s) {
  return parseHHMM(s) !== null;
}

/** Minutes-of-day for a Date in local time. */
export function minutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes();
}

/**
 * Is `date` inside the active window [start, end)? Supports normal same-day
 * windows (09:00–18:00) and overnight windows (22:00–06:00). Fails OPEN
 * (returns true) if either bound is malformed, so reminders never silently die.
 */
export function isWithinActiveHours(date, startHHMM, endHHMM) {
  const s = parseHHMM(startHHMM);
  const e = parseHHMM(endHHMM);
  if (s === null || e === null) return true;
  const now = minutesOfDay(date);
  if (s === e) return true;       // zero-width configured as "always on"
  if (s < e) return now >= s && now < e;
  return now >= s || now < e;     // overnight window
}

/** Fraction of goal reached, clamped to [0, 1]. */
export function progressFraction(totalMl, goalMl) {
  if (!(goalMl > 0)) return 0;
  return Math.max(0, Math.min(1, totalMl / goalMl));
}

export function isGoalReached(totalMl, goalMl) {
  return goalMl > 0 && totalMl >= goalMl;
}

/** Format ml as a compact liters label: 2000 -> "2L", 1750 -> "1.75L". */
export function litersLabel(ml) {
  const liters = (Number(ml) || 0) / 1000;
  const rounded = Math.round(liters * 100) / 100;
  // Trim trailing zeros without exponent surprises.
  const str = rounded
    .toFixed(2)
    .replace(/\.?0+$/, "");
  return `${str}L`;
}

/** Number of "glasses" a volume represents, at the given sip size. */
export function glassesCount(ml, sipSizeMl) {
  if (!(sipSizeMl > 0)) return 0;
  return Math.round((Number(ml) || 0) / sipSizeMl);
}

/**
 * Return a new log object containing only the most recent `keepDays` days
 * (inclusive of today). Lexicographic comparison is valid for YYYY-MM-DD keys.
 */
export function pruneLog(log, todayKey, keepDays = KEEP_DAYS) {
  if (!log || typeof log !== "object") return {};
  const cutoff = addDaysToKey(todayKey, -(keepDays - 1));
  const out = {};
  for (const key of Object.keys(log)) {
    if (key >= cutoff) out[key] = log[key];
  }
  return out;
}

/** Morning-summary body text. */
export function summaryText(yesterdayMl, goalMl, sipSizeMl) {
  return `Yesterday: ${litersLabel(yesterdayMl)} of ${litersLabel(goalMl)} (${glassesCount(
    yesterdayMl,
    sipSizeMl
  )} glasses).`;
}

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
};

/**
 * Coerce arbitrary/partial input into a valid settings object, clamping numbers
 * to their limits and falling back to defaults for anything malformed. Used by
 * both the popup (on save) and storage (on read) so bad data can never brick the
 * reminder loop.
 */
export function sanitizeSettings(input, defaults) {
  const src = input && typeof input === "object" ? input : {};
  return {
    dailyGoalMl: clampInt(
      src.dailyGoalMl,
      LIMITS.goalMl.min,
      LIMITS.goalMl.max,
      defaults.dailyGoalMl
    ),
    sipSizeMl: clampInt(
      src.sipSizeMl,
      LIMITS.sipMl.min,
      LIMITS.sipMl.max,
      defaults.sipSizeMl
    ),
    intervalMin: clampInt(
      src.intervalMin,
      Math.max(MIN_INTERVAL_MIN, LIMITS.intervalMin.min),
      LIMITS.intervalMin.max,
      defaults.intervalMin
    ),
    activeStart: isValidHHMM(src.activeStart) ? src.activeStart : defaults.activeStart,
    activeEnd: isValidHHMM(src.activeEnd) ? src.activeEnd : defaults.activeEnd,
    onboarded: Boolean(src.onboarded),
  };
}
