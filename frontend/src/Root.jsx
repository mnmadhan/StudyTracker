// src/Root.jsx
// Owns the signed-in session and local-first cloud sync:
//   * every change is saved on the device immediately (works offline),
//   * then pushed to the account after a short delay,
//   * and pulled again on focus / reconnect / every 30s so another device's edits appear.
// Conflicts (two devices edited before syncing) are merged, never overwritten.
import { useState, useEffect, useRef, useCallback } from "react";
import App from "./App.jsx";
import AuthScreen from "./AuthScreen.jsx";
import AccountMenu from "./AccountMenu.jsx";
import { setAuthToken, setUnauthorizedHandler, pullData, pushData, deleteAccount, fetchMe } from "./api";
import { getJSON, setJSON, remove, readLegacyData, clearLegacyData } from "./storage";
import { mergeDocs } from "./merge";

const SESSION_KEY = "st_session";
const cacheKey = id => `st_data_${id}`;
const EMPTY = { goals: [] };

export default function Root() {
  const [session, setSession] = useState(undefined); // undefined = still loading, null = signed out

  const clearSession = useCallback(() => {
    setAuthToken(null);
    remove(SESSION_KEY);
    setSession(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    let cancelled = false;
    (async () => {
      const saved = await getJSON(SESSION_KEY);
      if (cancelled) return;
      if (saved?.token && saved?.user) {
        setAuthToken(saved.token);
        setSession(saved);
        fetchMe().catch(() => {}); // a 401 triggers clearSession; network errors are ignored (offline use)
      } else {
        setSession(null);
      }
    })();
    return () => { cancelled = true; };
  }, [clearSession]);

  const onAuthed = useCallback(({ token, user }) => {
    const s = { token, user };
    setAuthToken(token);
    setJSON(SESSION_KEY, s);
    setSession(s);
  }, []);

  if (session === undefined) return <div className="boot-screen">Loading…</div>;
  if (!session) return <AuthScreen onAuthed={onAuthed} />;
  return <SyncedApp key={session.user.id} user={session.user} onSignedOut={clearSession} />;
}

function SyncedApp({ user, onSignedOut }) {
  const [data, setData] = useState(EMPTY);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("syncing");
  const [syncError, setSyncError] = useState("");

  const dataRef = useRef(EMPTY);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const revRef = useRef(0);
  const busyRef = useRef(false);
  const againRef = useRef(false);
  const timerRef = useRef(null);
  const syncRef = useRef(async () => {});

  const persist = useCallback(
    () => setJSON(cacheKey(user.id), { data: dataRef.current, version: versionRef.current, dirty: dirtyRef.current }),
    [user.id]
  );

  const adopt = useCallback((doc, version, dirty) => {
    dataRef.current = doc;
    versionRef.current = version;
    dirtyRef.current = dirty;
    revRef.current += 1;
    setData(doc);
  }, []);

  syncRef.current = async () => {
    if (busyRef.current) { againRef.current = true; return; }
    busyRef.current = true;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        againRef.current = false;
        if (dirtyRef.current) {
          setStatus("syncing");
          const sentRev = revRef.current;
          try {
            const r = await pushData(dataRef.current, versionRef.current);
            versionRef.current = r.version;
            if (revRef.current === sentRev) dirtyRef.current = false;
          } catch (e) {
            if (e.status !== 409) throw e;
            // Another device saved first: merge its copy with ours and try again.
            adopt(mergeDocs(dataRef.current, e.body.data), e.body.version, true);
            persist();
            continue;
          }
        } else {
          const r = await pullData();
          // Re-check dirty: the user may have edited while the request was in flight.
          if (r.data && r.version > versionRef.current && !dirtyRef.current) adopt(r.data, r.version, false);
        }
        persist();
        if (!dirtyRef.current && !againRef.current) break;
      }
      setSyncError("");
      setStatus(dirtyRef.current ? "syncing" : "synced");
    } catch (e) {
      setSyncError(e.message);
      setStatus(e.network ? "offline" : "error");
    } finally {
      busyRef.current = false;
    }
  };

  // Called by the planner for every change.
  const update = useCallback(next => {
    dataRef.current = next;
    revRef.current += 1;
    dirtyRef.current = true;
    setData(next);
    persist();
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => syncRef.current(), 1200);
  }, [persist]);

  // Initial load: device cache -> else server copy -> else data from the pre-accounts app.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cache = await getJSON(cacheKey(user.id));
      if (cancelled) return;
      if (cache?.data && Array.isArray(cache.data.goals)) {
        adopt(cache.data, cache.version || 0, !!cache.dirty);
      } else {
        let server = null;
        try { server = await pullData(); } catch { /* offline: start from local, sync later */ }
        if (cancelled) return;
        const legacy = readLegacyData();
        if (server?.data) {
          // Existing account: bring this device's old (pre-login) goals along instead of dropping them.
          adopt(legacy ? mergeDocs(legacy, server.data) : server.data, server.version, !!legacy);
        } else if (legacy) {
          adopt(legacy, server?.version || 0, true);
        } else {
          adopt(EMPTY, server?.version || 0, false);
        }
        await persist();
        if (legacy) clearLegacyData();
      }
      setReady(true);
      syncRef.current();
    })();
    return () => { cancelled = true; };
  }, [user.id, adopt, persist]);

  // Keep devices in step: periodic, on tab focus / app resume, and when the network returns.
  useEffect(() => {
    if (!ready) return;
    const run = () => syncRef.current();
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    const iv = setInterval(run, 30000);
    window.addEventListener("online", run);
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(iv);
      clearTimeout(timerRef.current);
      window.removeEventListener("online", run);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready]);

  const signOut = async () => {
    clearTimeout(timerRef.current);
    if (dirtyRef.current) {
      await syncRef.current();
      if (dirtyRef.current && !confirm("Some changes haven't synced yet and will be lost if you sign out. Sign out anyway?")) return;
    }
    await remove(cacheKey(user.id));
    onSignedOut();
  };

  const removeAccount = async () => {
    if (!confirm("Permanently delete your account and all synced data? This cannot be undone.")) return;
    try {
      await deleteAccount();
    } catch (e) {
      alert(e.message);
      return;
    }
    await remove(cacheKey(user.id));
    onSignedOut();
  };

  if (!ready) return <div className="boot-screen">Loading your data…</div>;

  return (
    <App
      data={data}
      update={update}
      accountMenu={
        <AccountMenu
          email={user.email}
          status={status}
          error={syncError}
          onSyncNow={() => syncRef.current()}
          onSignOut={signOut}
          onDelete={removeAccount}
        />
      }
    />
  );
}
