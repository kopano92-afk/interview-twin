import { useState } from "react";
import { Face } from "../components/Face";
import { Icon } from "../components/Icon";
import { Wordmark } from "../components/Logo";
import type { PanelistId } from "../types";
import { firebaseConfigured, friendlyAuthError, signInEmail, signInGoogle } from "../lib/firebase";

const idle = () => 0;

/** One line each panelist is known for, so the lineup reads like people rather than avatars. */
const LINEUP: { id: PanelistId; quip: string }[] = [
  { id: "thandi", quip: "\u201cTell me about a time it went wrong.\u201d" },
  { id: "sipho", quip: "\u201cWalk me through how you\u2019d actually build it.\u201d" },
  { id: "ceo", quip: "\u201cWhy should we pick you over the next person?\u201d" },
];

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
          <Wordmark />
        </span>
        <span className="tagline">Mock panel interviews, made in Joburg</span>
      </header>
      <main className="landing">
        <div className="landing-top">
        <section className="landing-copy">
          <p className="eyebrow">Practise with a three-person panel</p>
          <h1 className="hero">
            Face the panel <em>before</em> the panel.
          </h1>
          <p className="lead">
            Paste a job ad and your CV. Thandi from HR, Sipho the tech lead and the CEO interview you out loud for 10 minutes, then show you
            exactly how to do better.
          </p>
          <div className="lineup" aria-hidden>
            <p className="lineup-label">Your panel</p>
            <div className="panel-preview">
              {LINEUP.map((l) => (
                <div key={l.id}>
                  <Face id={l.id} speaking={false} getLevel={idle} />
                  <p className="quip">{l.quip}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="card signin-card" aria-label="Sign in">
          <h2>Start practising</h2>
          <p className="sub">Your first practice round is free. No card needed.</p>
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
        </div>

        <section aria-labelledby="how-title">
          <h2 className="section-title" id="how-title">How a session runs</h2>
          <ol className="how">
            <li>
              <strong>Bring the job</strong>
              Paste the job ad and your CV, or pick a role a company posted here.
            </li>
            <li>
              <strong>Read the homework</strong>
              The panel researches the company, checks the ad for scam signs and maps the area around the address.
            </li>
            <li>
              <strong>Answer out loud</strong>
              On camera, for real. The panel cuts in when an answer runs long or drifts, like a real one would.
            </li>
            <li>
              <strong>Fix what was weak</strong>
              See your scores, retake your weakest answer and tailor your CV to this job.
            </li>
          </ol>
        </section>

        <section aria-labelledby="what-title">
          <h2 className="section-title" id="what-title">What you walk away with</h2>
          <div className="features">
            <div className="feature">
              <span className="ico"><Icon name="mic" /></span>
              <div>
                <strong>A panel that talks back</strong>
                <p>Three interviewers with their own voices, who push back on vague answers and build on each other.</p>
              </div>
            </div>
            <div className="feature">
              <span className="ico"><Icon name="shield" /></span>
              <div>
                <strong>A scam and safety check</strong>
                <p>Warning signs quoted straight from the ad, plus reported incidents near the address on a satellite map.</p>
              </div>
            </div>
            <div className="feature">
              <span className="ico"><Icon name="chart" /></span>
              <div>
                <strong>An honest report</strong>
                <p>Clarity, relevance, confidence and eye contact, with a stronger version of your weakest answer.</p>
              </div>
            </div>
            <div className="feature">
              <span className="ico"><Icon name="pen" /></span>
              <div>
                <strong>A CV that fits the job</strong>
                <p>Rewritten for this role using only facts from your CV and your answers, as a one-page PDF.</p>
              </div>
            </div>
          </div>
        </section>

        <footer className="landing-foot">
          <span>Interview Twin. Built in Johannesburg for South African job seekers.</span>
          <span>Audio, video and your CV are never stored.</span>
        </footer>
      </main>
    </>
  );
}
