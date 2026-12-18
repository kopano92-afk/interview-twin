import { Loader } from "../components/Loader";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { has, planChanged, sastDate, useMe, usePaymentsOn } from "../lib/plan";
import type { Counter } from "../types";
import { PlansLink } from "../components/Paid";

interface HistoryEntry {
  id: string;
  at: number;
  label: string;
  mode: "live" | "standard";
  minutes: number;
  overall: number;
  scores: { clarity: number; relevance: number; confidence: number; eyeContact: number };
  fillerPerMin?: number;
  wordsPerMin?: number;
}

interface Story {
  id: string;
  at: number;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  tags: string[];
}

export interface CheckinView {
  id: string;
  contactName: string;
  contactEmail: string;
  place: string;
  startsAt: number;
  expectedOutAt: number;
  alertAt: number | null;
  status: "active" | "alerted";
}

const USAGE: { key: Counter; label: string }[] = [
  { key: "interviews", label: "Interviews" },
  { key: "liveInterviews", label: "Live voice" },
  { key: "retakes", label: "Retakes" },
  { key: "cvFixes", label: "CV fixes" },
  { key: "coverLetters", label: "Cover letters" },
  { key: "starDrafts", label: "STAR story drafts" },
  { key: "salaryLookups", label: "Salary lookups" },
  { key: "negotiations", label: "Negotiation rounds" },
  { key: "dayPacks", label: "Interview-day packs" },
  { key: "checkins", label: "Safety check-ins" },
  { key: "safetyChecks", label: "Location safety checks" },
];

const sastTime = (ms: number) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(ms);

/** A small line chart of overall scores, oldest on the left. */
function ProgressChart({ history }: { history: HistoryEntry[] }) {
  const points = [...history].sort((a, b) => a.at - b.at).slice(-20);
  if (points.length === 0) return <p className="hint">Finish an interview to start your progress chart.</p>;
  const W = 640;
  const H = 200;
  const pad = 28;
  const x = (i: number) => (points.length === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (points.length - 1));
  const y = (v: number) => H - pad - (v / 100) * (H - pad * 2);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.overall).toFixed(1)}`).join(" ");
  const first = points[0]?.overall ?? 0;
  const last = points[points.length - 1]?.overall ?? 0;
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Overall score went from ${first} to ${last} over ${points.length} interviews`}>
        {[25, 50, 75].map((g) => (
          <g key={g}>
            <line x1={pad} x2={W - pad} y1={y(g)} y2={y(g)} className="grid-line" />
            <text x={4} y={y(g) + 4} className="axis">
              {g}
            </text>
          </g>
        ))}
        <path d={line} className="chart-line" />
        {points.map((p, i) => (
          <circle key={p.id} cx={x(i)} cy={y(p.overall)} r={5} className="chart-dot">
            <title>
              {p.label}: {p.overall} ({sastDate(p.at)})
            </title>
          </circle>
        ))}
      </svg>
      {points.length > 1 && (
        <p className={last >= first ? "ok" : "warn"}>
          {last >= first ? `Up ${last - first} points` : `Down ${first - last} points`} since your first interview here.
        </p>
      )}
      <table className="history">
        <thead>
          <tr>
            <th>When</th>
            <th>Job</th>
            <th>Score</th>
            <th>Fillers/min</th>
          </tr>
        </thead>
        <tbody>
          {[...points].reverse().map((p) => (
            <tr key={p.id}>
              <td>{sastDate(p.at)}</td>
              <td>{p.label}</td>
              <td>{p.overall}</td>
              <td>{p.fillerPerMin == null ? "–" : p.fillerPerMin.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function CheckinList({ list, onChange }: { list: CheckinView[]; onChange: () => void }) {
  const [error, setError] = useState<string | null>(null);
  if (list.length === 0) return <p className="hint">No active check-ins.</p>;
  return (
    <>
      {error && <p className="error">{error}</p>}
      <ul className="checkins">
        {list.map((c) => (
          <li key={c.id} className={c.status}>
            <div>
              <b>{c.place}</b>
              <p className="muted">
                Out by {sastTime(c.expectedOutAt)}. {c.contactName} gets an email {c.alertAt ? `at ${sastTime(c.alertAt)}` : "soon"} unless you tap I'm safe.
              </p>
              {c.status === "alerted" && <p className="error">{c.contactName} has been sent your alert.</p>}
            </div>
            <button
              className="btn primary small"
              onClick={async () => {
                setError(null);
                try {
                  await api(`/checkins/${encodeURIComponent(c.id)}/safe`, { method: "POST" });
                  onChange();
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            >
              I'm safe
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Account() {
  const { me, refresh } = useMe();
  const paymentsOn = usePaymentsOn();
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [stories, setStories] = useState<Story[] | null>(null);
  const [checkins, setCheckins] = useState<CheckinView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(async () => {
    const [s, c] = await Promise.all([
      api<{ stories: Story[] }>("/stories").catch(() => ({ stories: [] })),
      api<{ checkins: CheckinView[] }>("/checkins").catch(() => ({ checkins: [] })),
    ]);
    setStories(s.stories);
    setCheckins(c.checkins);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!me) return;
    if (!has(me, "progress")) {
      setHistory([]);
      return;
    }
    api<{ history: HistoryEntry[] }>("/progress")
      .then((r) => setHistory(r.history))
      .catch((err) => {
        if (!(err instanceof ApiError && err.upgrade)) setError((err as Error).message);
        setHistory([]);
      });
  }, [me]);

  if (!me) return <Loader label="Opening your plan" />;

  const paid = me.plan !== "free";
  return (
    <main className="screen">
      <p className="eyebrow">My plan</p>
      <section className="card">
        <div className="row between wrap">
          <div>
            <h1 className="title">
              <span className={`plan-badge big ${me.plan}`}>{me.planName}</span>
            </h1>
            {paid && me.periodEnd && (
              <p className="muted">
                {me.status === "active" ? `Renews ${sastDate(me.periodEnd)}` : `Ends ${sastDate(me.periodEnd)}. It won't renew.`}
                {me.source === "admin" ? " (set by the app owner for testing)" : ""}
              </p>
            )}
            {me.packs.map((p) => (
              <p key={p.id} className="muted">
                Interview Day Pack active until {sastDate(p.expiresAt)}.
              </p>
            ))}
          </div>
          <PlansLink className="btn primary">{paid ? "Change plan" : "Upgrade"}</PlansLink>
        </div>
        <h3>This month</h3>
        <div className="usage">
          {USAGE.filter((u) => me.limits[u.key] > 0 || (me.used[u.key] ?? 0) > 0 || me.remaining[u.key] > 0).map((u) => {
            const total = me.remaining[u.key] + (me.used[u.key] ?? 0);
            const used = me.used[u.key] ?? 0;
            return (
              <div key={u.key} className="bar-row">
                <span>{u.label}</span>
                <div className="track">
                  <div className="fill" style={{ width: `${total ? Math.min(100, (used / total) * 100) : 0}%`, background: me.remaining[u.key] === 0 ? "var(--bad)" : "var(--accent)" }} />
                </div>
                <span className="val">
                  {used}/{total}
                </span>
              </div>
            );
          })}
        </div>
        {paymentsOn && paid && me.status === "active" && me.source === "payfast" && (
          <div className="cancel-row">
            {confirmCancel ? (
              <>
                <p>Stop renewing? You keep {me.planName} until {me.periodEnd ? sastDate(me.periodEnd) : "the end of this month"}.</p>
                <div className="row">
                  <button
                    className="btn danger small"
                    onClick={async () => {
                      setError(null);
                      try {
                        await api("/billing/cancel", { method: "POST" });
                        setConfirmCancel(false);
                        setNote("Your plan won't renew. You keep it until the end of the month you paid for.");
                        planChanged();
                        void refresh();
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                  >
                    Yes, stop renewing
                  </button>
                  <button className="link" onClick={() => setConfirmCancel(false)}>
                    Keep it
                  </button>
                </div>
              </>
            ) : (
              <button className="link" onClick={() => setConfirmCancel(true)}>
                Cancel subscription
              </button>
            )}
          </div>
        )}
      </section>

      {note && <p className="ok">{note}</p>}
      {error && <p className="error">{error}</p>}

      <section className="card">
        <h2>Progress</h2>
        {has(me, "progress") ? (
          history === null ? <div className="spinner small" /> : <ProgressChart history={history} />
        ) : (
          <p className="hint">
            Starter and up keep your scores so you can see yourself improve.<PlansLink />
          </p>
        )}
      </section>

      <section className="card">
        <h2>Answer bank</h2>
        <p className="hint">STAR stories you saved from your answers. Reuse them in real interviews.</p>
        {stories === null ? (
          <div className="spinner small" />
        ) : stories.length === 0 ? (
          <p className="hint">{has(me, "answerBank") ? "No stories yet. In a report, tap Save as a STAR story on any answer." : "The answer bank is part of Pro."}</p>
        ) : (
          <ul className="stories">
            {stories.map((s) => (
              <li key={s.id}>
                <details>
                  <summary>
                    <b>{s.title}</b> {s.tags.map((t) => <span key={t} className="pill">{t}</span>)}
                  </summary>
                  <dl>
                    <dt>Situation</dt>
                    <dd>{s.situation}</dd>
                    <dt>Task</dt>
                    <dd>{s.task}</dd>
                    <dt>Action</dt>
                    <dd>{s.action}</dd>
                    <dt>Result</dt>
                    <dd>{s.result}</dd>
                  </dl>
                  <button
                    className="link"
                    onClick={async () => {
                      try {
                        await api(`/stories/${encodeURIComponent(s.id)}`, { method: "DELETE" });
                        setStories((xs) => (xs ?? []).filter((x) => x.id !== s.id));
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                  >
                    Delete this story
                  </button>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Safety check-ins</h2>
        <CheckinList list={checkins} onChange={() => void load()} />
      </section>

      <section className="card danger-zone">
        <h2>Your data</h2>
        <p className="muted">
          We keep your plan, this month's counts, your interview scores, your saved stories and any active check-in. CVs, transcripts, audio and video are
          never stored.
        </p>
        {confirmDelete ? (
          <div className="row wrap">
            <span>Delete your scores, stories and check-ins? This can't be undone.</span>
            <button
              className="btn danger small"
              onClick={async () => {
                setError(null);
                try {
                  await api("/me/data", { method: "DELETE" });
                  setConfirmDelete(false);
                  setHistory([]);
                  setStories([]);
                  setCheckins([]);
                  setNote("Deleted. Your plan and this month's counts stay so billing still works.");
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            >
              Delete my data
            </button>
            <button className="link" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button className="btn danger small" onClick={() => setConfirmDelete(true)}>
            Delete my data
          </button>
        )}
      </section>
    </main>
  );
}
