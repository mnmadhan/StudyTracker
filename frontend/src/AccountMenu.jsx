import { useState, useEffect, useRef } from "react";
import { User } from "lucide-react";

const STATUS_TEXT = {
  synced: "All changes saved to the cloud",
  syncing: "Saving…",
  offline: "Offline — changes are kept on this device and will sync when you're back online",
  error: "Couldn't sync"
};

export default function AccountMenu({ email, status, error, onSyncNow, onSignOut, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); };
  }, [open]);

  return (
    <div className="acct" ref={ref}>
      <button className="acct-btn" onClick={() => setOpen(o => !o)} aria-label="Account" aria-expanded={open}>
        <span className={`acct-dot ${status}`} />
        <User size={15} />
        <span className="acct-lbl">{email}</span>
      </button>
      {open && (
        <div className="acct-pop">
          <div className="acct-email">{email}</div>
          <div className="acct-status">
            {STATUS_TEXT[status] || ""}{status === "error" && error ? `: ${error}` : ""}
          </div>
          <div className="acct-row">
            <button onClick={() => { onSyncNow(); }}>Sync now</button>
            <button onClick={() => { setOpen(false); onSignOut(); }}>Sign out</button>
            <button className="danger" onClick={() => { setOpen(false); onDelete(); }}>Delete account…</button>
          </div>
        </div>
      )}
    </div>
  );
}
