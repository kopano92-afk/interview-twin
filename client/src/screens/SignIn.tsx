import { useState } from "react";
import { Face } from "../components/Face";
import { firebaseConfigured, friendlyAuthError, signInEmail, signInGoogle } from "../lib/firebase";

const idle = () => 0;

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
    <>
      <header className="topbar">
        <span className="logo">
          Interview<span>Twin</span>
        </span>
      </header>
      <main className="landing">
        <section className="landing-copy">
          <p className="eyebrow">AI mock panel interview</p>
          <h1 className="hero">
            Face the panel
            <br />
            <span className="accent">before</span> the panel.
          </h1>
          <p className="lead">
            Paste a job ad and your CV. Thandi from HR, Sipho the tech lead and the CEO interview you out loud for 10 minutes, then show you
            exactly how to do better.
          </p>
          <div className="panel-preview" aria-hidden>
            <Face id="thandi" speaking getLevel={idle} />
            <Face id="sipho" speaking={false} getLevel={idle} />
            <Face id="ceo" speaking={false} getLevel={idle} />
          </div>
          <ol className="how">
            <li>Paste the job ad and your CV, or pick a role a company posted.</li>
            <li>Read the panel's homework on the company, the scam check and the safety map of the job's area.</li>
            <li>Answer out loud on camera. The panel interrupts long or off-topic answers, like a real one.</li>
            <li>Get your score, retake your weakest answer, and fix your CV for this job.</li>
          </ol>
          <div className="features">
            <div className="feature">
              <span className="ico">◎</span>
              <strong>Live voice panel</strong>
              <p>Three interviewers who push back on vague answers.</p>
            </div>
            <div className="feature">
              <span className="ico">⚑</span>
              <strong>Scam and safety check</strong>
              <p>Warning signs quoted from the ad, plus news reports near the address on a satellite map.</p>
            </div>
            <div className="feature">
              <span className="ico">▲</span>
              <strong>Honest report</strong>
              <p>Clarity, relevance, confidence and eye contact, with a better answer to your weakest one.</p>
            </div>
            <div className="feature">
              <span className="ico">✎</span>
              <strong>CV fixer</strong>
              <p>Tailored to the job using only your real facts, as a one-page PDF.</p>
            </div>
          </div>
        </section>

        <section className="card signin-card" aria-label="Sign in">
          <h2>Start your interview</h2>
          <button className="btn primary big" disabled={busy} onClick={() => run(signInGoogle)}>
            Continue with Google
          </button>
          <div className="divider">or use email</div>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => signInEmail(email.trim(), password, creating));
            }}
          >
            <label className="sr-only" htmlFor="email">
              Email
            </label>
            <input id="email" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
            <label className="sr-only" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete={creating ? "new-password" : "current-password"}
              placeholder="Password (6+ characters)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              maxLength={200}
            />
            <button className="btn" disabled={busy} type="submit">
              {busy ? "Signing in…" : creating ? "Create account" : "Sign in with email"}
            </button>
            <button type="button" className="link" onClick={() => setCreating(!creating)}>
              {creating ? "I already have an account" : "New here? Create an account"}
            </button>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p className="hint">No video, audio or CV is stored. Your camera and mic are only used during the interview.</p>
        </section>
      </main>
    </>
  );
}
