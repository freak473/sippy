// The only module that touches chrome.storage. Everything is promise-based
// (MV3 chrome.storage supports promises). Reads always merge over defaults +
// sanitize, so callers can trust the shape they get back.

import {
  DEFAULT_SETTINGS,
  DEFAULT_STATE,
  STORAGE_KEYS,
} from "./constants.js";
import { dateKey, sumMl, pruneLog, sanitizeSettings } from "./hydration.js";

const { SETTINGS, LOG, STATE } = STORAGE_KEYS;

async function readKey(key, fallback) {
  const got = await chrome.storage.local.get(key);
  return got[key] === undefined ? fallback : got[key];
}

export async function getSettings() {
  const raw = await readKey(SETTINGS, {});
  // Preserve onboarded through sanitize (sanitize already handles it).
  return sanitizeSettings({ ...DEFAULT_SETTINGS, ...raw }, DEFAULT_SETTINGS);
}

export async function setSettings(patch) {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...patch }, DEFAULT_SETTINGS);
  await chrome.storage.local.set({ [SETTINGS]: next });
  return next;
}

export async function getState() {
  const raw = await readKey(STATE, {});
  return { ...DEFAULT_STATE, ...(raw && typeof raw === "object" ? raw : {}) };
}

export async function setState(patch) {
  const current = await getState();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [STATE]: next });
  return next;
}

export async function getLog() {
  const raw = await readKey(LOG, {});
  return raw && typeof raw === "object" ? raw : {};
}

/** Total ml logged today (local calendar day). */
export async function getTodayTotal(now = new Date()) {
  const log = await getLog();
  return sumMl(log[dateKey(now)]);
}

/**
 * Append a sip to today's log, prune to the retention window, and persist.
 * Returns the new today total. Goal-reached side effects are handled centrally
 * in the service worker via storage.onChanged, not here.
 */
export async function recordSip(ml, now = new Date()) {
  const amount = Number(ml);
  if (!Number.isFinite(amount) || amount <= 0) return getTodayTotal(now);

  const key = dateKey(now);
  const log = await getLog();
  const day = Array.isArray(log[key]) ? log[key].slice() : [];
  day.push({ ts: now.getTime(), ml: amount });

  const nextLog = pruneLog({ ...log, [key]: day }, key);
  await chrome.storage.local.set({ [LOG]: nextLog });
  return sumMl(nextLog[key]);
}

/** Prune the log to the retention window (used on day rollover). */
export async function pruneOldDays(now = new Date()) {
  const key = dateKey(now);
  const log = await getLog();
  const pruned = pruneLog(log, key);
  if (Object.keys(pruned).length !== Object.keys(log).length) {
    await chrome.storage.local.set({ [LOG]: pruned });
  }
}
