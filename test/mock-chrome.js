// Minimal in-memory mock of the chrome.* surface Sippy uses, good enough to run
// background.js and storage.js under Node. storage.local.set faithfully fires
// storage.onChanged so the central goal-reached path is actually exercised.

export function makeChrome() {
  const store = {};
  const onChangedListeners = [];
  const notifications = new Map();
  const created = [];
  const cleared = [];
  const alarms = {};
  const tabsCreated = [];
  const captured = { onInstalled: [], onStartup: [], onAlarm: [], onButtonClicked: [], onClicked: [] };
  let permissionLevel = "granted";

  async function dispatchChange(changes) {
    for (const cb of onChangedListeners.slice()) {
      await cb(changes, "local");
    }
  }

  const chrome = {
    storage: {
      local: {
        async get(key) {
          if (key == null) return { ...store };
          if (typeof key === "string") return key in store ? { [key]: store[key] } : {};
          const out = {};
          for (const k of key) if (k in store) out[k] = store[k];
          return out;
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: store[k], newValue: v };
            store[k] = v;
          }
          await dispatchChange(changes);
        },
      },
      onChanged: { addListener: (cb) => onChangedListeners.push(cb) },
    },
    alarms: {
      create: (name, info) => {
        alarms[name] = info;
      },
      get: async (name) => alarms[name],
      onAlarm: { addListener: (cb) => captured.onAlarm.push(cb) },
    },
    notifications: {
      create: (id, opts) => {
        notifications.set(id, opts);
        created.push(id);
      },
      clear: (id) => {
        notifications.delete(id);
        cleared.push(id);
      },
      getPermissionLevel: (cb) => cb(permissionLevel),
      onButtonClicked: { addListener: (cb) => captured.onButtonClicked.push(cb) },
      onClicked: { addListener: (cb) => captured.onClicked.push(cb) },
    },
    runtime: {
      onInstalled: { addListener: (cb) => captured.onInstalled.push(cb) },
      onStartup: { addListener: (cb) => captured.onStartup.push(cb) },
      getURL: (p) => `chrome-extension://test/${p}`,
    },
    tabs: { create: (o) => tabsCreated.push(o) },
  };

  function reset() {
    for (const k of Object.keys(store)) delete store[k];
    for (const k of Object.keys(alarms)) delete alarms[k];
    notifications.clear();
    created.length = 0;
    cleared.length = 0;
    tabsCreated.length = 0;
  }

  return {
    chrome,
    store,
    created,
    cleared,
    notifications,
    alarms,
    tabsCreated,
    captured,
    reset,
    setPermission: (level) => {
      permissionLevel = level;
    },
  };
}

/** Drain queued microtasks/macrotasks so fire-and-forget listeners settle. */
export async function settle() {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
}
