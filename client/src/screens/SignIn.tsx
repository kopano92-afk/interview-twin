import { useState } from "react";
import { firebaseConfigured, friendlyAuthError, signInEmail, signInGoogle } from "../lib/firebase";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!firebaseConfigured) {
    return (
      <main className="screen narrow">
        <h1 className="hero">Interview Twin</h1>
        <p className="error">Firebase isn't set up yet. Fill in the VITE_FIREBASE_* values in .env (see README), then restart npm run dev.</p>
      </main>
    );
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen narrow">
      <p className="eyebrow">DevFest Soweto 2026</p>
      <h1 className="hero">
        Face the panel
        <br />
        <span className="accent">before</span> the panel.
      </h1>
      <p className="lead">Interview Twin is a live AI interview panel: HR, a tech lead and the CEO question you out loud, then show you exactly how to do better.</p>
      <button className="btn primary big" disabled={busy} onClick={() => run(signInGoogle)}>
        Continue with Google
      </button>
      <div className="divider">or</div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => signInEmail(email.trim(), password, creating));
        }}
      >
        <input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
        <input
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
          maxLength={200}
        />
        <button className="btn" disabled={busy} type="submit">
          {creating ? "Create account" : "Sign in with email"}
        </button>
        <button type="button" className="link" onClick={() => setCreating(!creating)}>
          {creating ? "I already have an account" : "New here? Create an account"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </main>
  );
}
