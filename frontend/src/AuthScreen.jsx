import { useState } from "react";
import { BookOpen } from "lucide-react";
import { login, register } from "./api";

const focusOnMount = el => { el?.focus(); };

export default function AuthScreen({ onAuthed }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isRegister = mode === "register";
  const submitLabel = isRegister ? "Create account" : "Sign in";

  const submit = async e => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await (isRegister ? register : login)(email.trim(), password);
      onAuthed(res);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><div className="sb-logo" style={{ width: 30, height: 30, borderRadius: 8 }}><BookOpen size={15} /></div>StudyTracker</div>
        <h2>{isRegister ? "Create your account" : "Welcome back"}</h2>
        <p className="auth-sub">
          {isRegister
            ? "Your goals and progress are saved to your account, so they follow you from laptop to phone."
            : "Sign in to load your goals and progress on this device."}
        </p>
        {error && <div className="auth-err" role="alert">{error}</div>}
        <label className="auth-field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} ref={focusOnMount} />
        </label>
        <label className="auth-field">
          <span>Password{isRegister ? " (min 8 characters)" : ""}</span>
          <input type="password" autoComplete={isRegister ? "new-password" : "current-password"} required minLength={isRegister ? 8 : undefined} maxLength={72}
            value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        <button className="auth-btn" type="submit" disabled={busy}>
          {busy ? "Please wait…" : submitLabel}
        </button>
        {busy && <div className="auth-note">The free server can take up to 30 seconds to wake up.</div>}
        <div className="auth-toggle">
          {isRegister ? "Already have an account? " : "New here? "}
          <button type="button" onClick={() => { setMode(isRegister ? "login" : "register"); setError(""); }}>
            {isRegister ? "Sign in" : "Create an account"}
          </button>
        </div>
      </form>
    </div>
  );
}
