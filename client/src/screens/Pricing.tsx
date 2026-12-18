import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { rand, startCheckout, useMe, type PlansResponse, type PublicPlan } from "../lib/plan";
import type { Counter } from "../types";

const LIMIT_LINES: { key: Counter; one: string; many: string }[] = [
  { key: "interviews", one: "practice interview", many: "practice interviews" },
  { key: "liveInterviews", one: "of them in Live voice", many: "of them in Live voice" },
  { key: "retakes", one: "retake", many: "retakes" },
  { key: "cvFixes", one: "CV fix", many: "CV fixes" },
  { key: "coverLetters", one: "cover letter", many: "cover letters" },
  { key: "dayPacks", one: "interview-day pack", many: "interview-day packs" },
  { key: "checkins", one: "safety check-in", many: "safety check-ins" },
  { key: "safetyChecks", one: "location safety check", many: "location safety checks" },
];

function limitLines(p: PublicPlan) {
  return LIMIT_LINES.filter((l) => p.limits[l.key] > 0).map((l) =>
    l.key === "interviews"
      ? `${p.limits.interviews} ${p.limits.interviews === 1 ? l.one : l.many} a month, up to ${p.interviewMinutes} min each`
      : `${p.limits[l.key]} ${p.limits[l.key] === 1 ? l.one : l.many}`,
  );
}

export function Pricing({ cancelled }: { cancelled: boolean }) {
  const [data, setData] = useState<PlansResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { me } = useMe();

  useEffect(() => {
    api<PlansResponse>("/plans")
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  const buy = async (id: PublicPlan["id"] | "interview_pack") => {
    setBusy(id);
    setError(null);
    try {
      await startCheckout(id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  };

  return (
    <main className="screen wide">
      <header className="page-head">
        <p className="eyebrow">Plans</p>
        <h1 className="title">Practise until you're ready</h1>
        <p className="lead">Prices in rand, VAT included. Cancel any time and keep your plan until the end of the month you paid for.</p>
      </header>
      {cancelled && <p className="warn">Payment cancelled. Nothing was charged.</p>}
      {error && <p className="error">{error}</p>}
      {data && !data.paymentsEnabled && (
        <p className="callout small">Payments aren't switched on for this app yet, so plans can't be bought right now. The app owner can set a plan for testing.</p>
      )}
      {!data && !error && <div className="spinner" />}
      {data && (
        <>
          <section className="plans">
            {data.plans.map((p) => {
              const current = me?.plan === p.id;
              const featured = p.id === "pro";
              return (
                <article key={p.id} className={`plan-card ${featured ? "featured" : ""} ${current ? "current" : ""}`}>
                  {featured && <span className="ribbon">Our pick</span>}
                  <h2>{p.name}</h2>
                  <p className="price">
                    {p.priceZar === 0 ? "R0" : rand(p.priceZar)}
                    {p.priceZar > 0 && <small>/month</small>}
                  </p>
                  <p className="muted">{p.tagline}</p>
                  <ul className="limits">
                    {limitLines(p).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                  <ul className="ticks">
                    {p.highlights.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                  {p.id === "free" ? (
                    <p className="hint">{current ? "Your plan" : "Always free"}</p>
                  ) : current ? (
                    <a className="btn" href="#/account">
                      Your plan
                    </a>
                  ) : (
                    <button className={`btn ${featured ? "primary" : ""}`} disabled={!data.paymentsEnabled || !!busy} onClick={() => void buy(p.id)}>
                      {busy === p.id ? "Opening PayFast…" : `Get ${p.name}`}
                    </button>
                  )}
                </article>
              );
            })}
          </section>

          <section className="card pack">
            <div>
              <p className="eyebrow">Once-off</p>
              <h2>
                {data.pack.name} <span className="price inline">{rand(data.pack.priceZar)}</span>
              </h2>
              <p className="muted">Got an interview coming up? Everything in Pro for {data.pack.days} days, no subscription.</p>
              <ul className="ticks">
                {data.pack.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
            <button className="btn primary" disabled={!data.paymentsEnabled || !!busy} onClick={() => void buy("interview_pack")}>
              {busy === "interview_pack" ? "Opening PayFast…" : `Buy for ${rand(data.pack.priceZar)}`}
            </button>
          </section>

          <section className="card small-print">
            <h3>Good to know</h3>
            <ul>
              <li>You pay on PayFast's own page. Interview Twin never sees your card.</li>
              <li>Unused interviews don't roll over. Counts reset on the 1st of each month (South African time).</li>
              <li>Job scam checks on the ad you paste are free on every plan.</li>
              <li>Your CV, audio and video are never stored. Paid plans keep your scores and the stories you save, and you can delete them any time.</li>
            </ul>
          </section>
        </>
      )}
    </main>
  );
}

/** PayFast sends people back here. The plan changes when PayFast's server confirms, usually within seconds. */
export function BillingReturn() {
  const { me, refresh } = useMe();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 20) return;
    const t = window.setTimeout(() => {
      void refresh();
      setTries((n) => n + 1);
    }, 3000);
    return () => window.clearTimeout(t);
  }, [tries, refresh]);
  const active = me && (me.plan !== "free" || me.packs.length > 0);
  return (
    <main className="screen narrow center">
      {active ? (
        <>
          <h1 className="title">You're on {me.packs.length > 0 && me.plan === "free" ? "the Interview Day Pack" : me.planName}</h1>
          <p className="lead">Thanks. Your new allowance is ready.</p>
          <a className="btn primary big" href="#">
            Start practising
          </a>
          <a className="link" href="#/account">
            See my plan
          </a>
        </>
      ) : tries < 20 ? (
        <>
          <div className="spinner" />
          <p className="lead">Waiting for PayFast to confirm your payment…</p>
          <p className="hint">This page checks every few seconds.</p>
        </>
      ) : (
        <>
          <h1 className="title">Still waiting for PayFast</h1>
          <p className="lead">PayFast hasn't confirmed the payment yet. If you were charged, your plan will switch on as soon as it does.</p>
          <a className="btn" href="#/account">
            Check my plan
          </a>
        </>
      )}
    </main>
  );
}
