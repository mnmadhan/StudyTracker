// src/Root.jsx
// Owns the signed-in session and wires the sync engine (syncEngine.js) to the UI.
import { useState, useEffect, useCallback } from "react";
import App from "./App.jsx";
import AuthScreen from "./AuthScreen.jsx";
import AccountMenu from "./AccountMenu.jsx";
import { setAuthToken, setUnauthorizedHandler, deleteAccount, fetchMe } from "./api";
import { getJSON, setJSON, remove } from "./storage";
import { createSyncEngine, cacheKey } from "./syncEngine";

const SESSION_KEY = "st_session";
const EMPTY = { goals: [] };

export default function Root() {
  const [session, setSession] = useState(undefined); // undefined = still loading, null = signed out

  const clearSession = useCallback(() => {
    setAuthToken(null);
    void remove(SESSION_KEY);
    setSession(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    let cancelled = false;

    async function restoreSession() {
      const saved = await getJSON(SESSION_KEY);
      if (cancelled) return;
      if (!saved?.token || !saved?.user) {
        setSession(null);
        return;
      }
      setAuthToken(saved.token);
      setSession(saved);
      // A 401 triggers clearSession; network errors are ignored so the app still works offline.
      fetchMe().catch(() => {});
    }

    void restoreSession();
    return () => { cancelled = true; };
  }, [clearSession]);

  const onAuthed = useCallback(({ token, user }) => {
    const next = { token, user };
    setAuthToken(token);
    void setJSON(SESSION_KEY, next);
    setSession(next);
  }, []);

  if (session === undefined) return <div className="boot-screen">Loading…</div>;
  if (!session) return <AuthScreen onAuthed={onAuthed} />;
  return <SyncedApp key={session.user.id} user={session.user} onSignedOut={clearSession} />;
}

function useSyncedData(userId) {
  const [data, setData] = useState(EMPTY);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("syncing");
  const [syncError, setSyncError] = useState("");

  // Created once per signed-in user; the callbacks are stable state setters.
  const [engine] = useState(() => createSyncEngine({
    userId,
    onData: setData,
    onStatus: (next, error) => {
      setStatus(next);
      if (error !== undefined) setSyncError(error);
    }
  }));

  useEffect(() => {
    let cancelled = false;
    engine.load().then(() => {
      if (cancelled) return;
      setReady(true);
      void engine.sync();
    });
    return () => { cancelled = true; engine.dispose(); };
  }, [engine]);

  // Keep devices in step: periodic, on tab focus / app resume, and when the network returns.
  useEffect(() => {
    if (!ready) return undefined;
    const run = () => { void engine.sync(); };
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    const interval = setInterval(run, 30000);
    window.addEventListener("online", run);
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", run);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready, engine]);

  return { engine, data, ready, status, syncError };
}

function SyncedApp({ user, onSignedOut }) {
  const { engine, data, ready, status, syncError } = useSyncedData(user.id);

  const signOut = async () => {
    engine.cancelPending();
    if (engine.isDirty()) {
      await engine.sync();
      const leave = !engine.isDirty() || confirm("Some changes haven't synced yet and will be lost if you sign out. Sign out anyway?");
      if (!leave) return;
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
      update={engine.update}
      accountMenu={
        <AccountMenu
          email={user.email}
          status={status}
          error={syncError}
          onSyncNow={() => { void engine.sync(); }}
          onSignOut={signOut}
          onDelete={removeAccount}
        />
      }
    />
  );
}
