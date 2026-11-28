// src/syncEngine.js
// Local-first sync for one signed-in user:
//   * every change is saved on the device immediately (works offline),
//   * then pushed to the account after a short delay,
//   * and pulled again so another device's edits appear.
// Two devices editing before syncing are merged (see merge.js), never overwritten.
import { pullData, pushData } from "./api";
import { getJSON, setJSON, readLegacyData, clearLegacyData } from "./storage";
import { mergeDocs } from "./merge";

export const cacheKey = id => `st_data_${id}`;
const EMPTY = { goals: [] };
const PUSH_DELAY_MS = 1200;
const MAX_ATTEMPTS = 4;

/**
 * @param {{ userId: string, onData: (doc: object) => void, onStatus: (status: string, error?: string) => void }} opts
 */
export function createSyncEngine({ userId, onData, onStatus }) {
  const s = { data: EMPTY, version: 0, dirty: false, rev: 0, busy: false, again: false, timer: null, current: null };

  const persist = () => setJSON(cacheKey(userId), { data: s.data, version: s.version, dirty: s.dirty });

  function adopt(doc, version, dirty) {
    s.data = doc;
    s.version = version;
    s.dirty = dirty;
    s.rev += 1;
    onData(doc);
  }

  // Send local changes. A 409 means another device saved first: merge its copy in and let the loop retry.
  async function pushDirty() {
    const sentRev = s.rev;
    try {
      const r = await pushData(s.data, s.version);
      s.version = r.version;
      if (s.rev === sentRev) s.dirty = false;
    } catch (e) {
      if (e.status !== 409) throw e;
      adopt(mergeDocs(s.data, e.body.data), e.body.version, true);
    }
  }

  // Fetch the server copy. Skipped if the user edited while the request was in flight.
  async function pullRemote() {
    const r = await pullData();
    if (r.data && r.version > s.version && !s.dirty) adopt(r.data, r.version, false);
  }

  async function syncLoop() {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      s.again = false;
      if (s.dirty) {
        onStatus("syncing");
        await pushDirty();
      } else {
        await pullRemote();
      }
      await persist();
      if (!s.dirty && !s.again) return;
    }
  }

  async function runOnce() {
    try {
      await syncLoop();
      onStatus(s.dirty ? "syncing" : "synced", "");
    } catch (e) {
      onStatus(e.network ? "offline" : "error", e.message);
    } finally {
      s.busy = false;
    }
  }

  // Safe to call from anywhere (timers, focus, buttons). Overlapping calls share one run.
  function sync() {
    if (s.busy) {
      s.again = true;
      return s.current;
    }
    s.busy = true;
    s.current = runOnce();
    return s.current;
  }

  // Called for every edit.
  function update(next) {
    s.data = next;
    s.rev += 1;
    s.dirty = true;
    onData(next);
    void persist();
    clearTimeout(s.timer);
    s.timer = setTimeout(sync, PUSH_DELAY_MS);
  }

  // First run on this device: take the server copy, and bring along goals made before accounts existed.
  async function firstLoad() {
    const server = await pullData().catch(() => null); // offline: start empty, sync later
    const legacy = readLegacyData();
    const version = server?.version || 0;
    if (server?.data) {
      adopt(legacy ? mergeDocs(legacy, server.data) : server.data, version, !!legacy);
    } else {
      adopt(legacy || EMPTY, version, !!legacy);
    }
    await persist();
    if (legacy) clearLegacyData();
  }

  async function load() {
    const cache = await getJSON(cacheKey(userId));
    if (cache?.data && Array.isArray(cache.data.goals)) {
      adopt(cache.data, cache.version || 0, !!cache.dirty);
    } else {
      await firstLoad();
    }
  }

  return {
    load,
    update,
    sync,
    isDirty: () => s.dirty,
    cancelPending: () => clearTimeout(s.timer),
    dispose: () => clearTimeout(s.timer)
  };
}
