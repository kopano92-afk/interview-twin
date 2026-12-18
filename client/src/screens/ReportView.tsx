import { useState } from "react";
import { api } from "../lib/api";
import { useMe, usePaymentsOn } from "../lib/plan";
import { PANEL, mmss, type DeliveryStats, type Feature, type ReportResponse, type RetakeScore } from "../types";

export function Ring({ value, label, big }: { value: number; label: string; big?: boolean }) {
  const r = big ? 54 : 30;
  const c = 2 * Math.PI * r;
  const color = value >= 75 ? "var(--good)" : value >= 55 ? "var(--accent)" : "var(--bad)";
  const size = (r + 8) * 2;
  return (
    <div className={`ring ${big ? "big" : ""}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-bg" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          className="ring-fg"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text">
          {value}
        </text>
      </svg>
      <span>{label}</span>
    </div>
  );
}

function Bar({ value, label }: { value: number; label: string }) {
  const color = value >= 75 ? "var(--good)" : value >= 55 ? "var(--accent)" : "var(--bad)";
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={label}>
        <div className="fill" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="val">{value}</span>
    </div>
  );
}

export type ReportTool = "cover" | "salary" | "daypack";

interface Props {
  data: ReportResponse;
  sessionId: string;
  retake: RetakeScore | null;
  /** undefined = the weakest answer; a number = that answer in the report (Pro). */
  onRetake: (answerIndex?: number) => void;
  onCv: () => void;
  onTool: (tool: ReportTool) => void;
  onNew: () => void;
}

interface Star {
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  tags: string[];
  fillIns: string[];
}

/** An upsell line. Left out entirely while payments are switched off. */
function Upgrade({ children }: { children: React.ReactNode }) {
  if (!usePaymentsOn()) return null;
  return (
    <p className="upsell">
      {children} <a href="#/pricing">See plans</a>
    </p>
  );
}

function Delivery({ d }: { d: DeliveryStats }) {
  return (
    <section className="card">
      <h3>How you sounded</h3>
      <div className="stat-row">
        <div className="stat">
          <b>{d.wordsPerMinute ?? "–"}</b>
          <span>words a minute</span>
        </div>
        <div className="stat">
          <b>{d.fillersPerMinute}</b>
          <span>filler words a minute</span>
        </div>
        <div className="stat">
          <b>{d.longestAnswerSeconds !== null ? mmss(d.longestAnswerSeconds) : "–"}</b>
          <span>longest answer</span>
        </div>
      </div>
      {d.topFillers.length > 0 && (
        <p>
          Most used:{" "}
          {d.topFillers.map((f, i) => (
            <span key={f.word} className="pill">
              “{f.word}” ×{f.count}
              {i < d.topFillers.length - 1 ? "" : ""}
            </span>
          ))}
        </p>
      )}
      {d.moments.length > 0 && (
        <details>
          <summary>When they happened ({d.moments.length})</summary>
          <ul className="moments">
            {d.moments.map((m, i) => (
              <li key={i}>
                <span className="time">{mmss(m.t)}</span> “{m.word}” in: <q>{m.context}</q>
              </li>
            ))}
          </ul>
        </details>
      )}
      {d.tips.length > 0 && (
        <ul>
          {d.tips.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ThankYou({ sessionId }: { sessionId: string }) {
  const [mail, setMail] = useState<{ subject: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <section className="card">
      <div className="row between">
        <h3>Thank-you email</h3>
        {!mail && (
          <button
            className="btn small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                setMail(await api("/thank-you", { body: { sessionId } }));
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Writing…" : "Write it"}
          </button>
        )}
      </div>
      <p className="hint">Send it within a day of the real interview. It mentions what you talked about.</p>
      {error && <p className="error">{error}</p>}
      {mail && (
        <>
          <p>
            <b>Subject:</b> {mail.subject}
          </p>
          <pre className="letter">{mail.body}</pre>
          <button
            className="btn small"
            onClick={() => {
              void navigator.clipboard.writeText(`Subject: ${mail.subject}\n\n${mail.body}`).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </>
      )}
    </section>
  );
}

/** Turns one answer into a STAR story the user can edit and save to their answer bank. */
function StoryMaker({ sessionId, index, onClose }: { sessionId: string; index: number; onClose: () => void }) {
  const [draft, setDraft] = useState<Star | null>(null);
  const [state, setState] = useState<"idle" | "drafting" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setState("drafting");
    setError(null);
    try {
      setDraft(await api<Star>("/stories/draft", { body: { sessionId, answerIndex: index } }));
      setState("idle");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  };
  if (!draft) {
    return (
      <div className="story-maker">
        {error && <p className="error">{error}</p>}
        <button className="btn small" disabled={state === "drafting"} onClick={() => void run()}>
          {state === "drafting" ? "Drafting…" : "Draft a STAR story from this answer"}
        </button>
        <button className="link" onClick={onClose}>
          Cancel
        </button>
      </div>
    );
  }
  const field = (k: "situation" | "task" | "action" | "result", label: string) => (
    <label className="field">
      <span>{label}</span>
      <textarea rows={3} value={draft[k]} maxLength={k === "action" ? 2000 : 1200} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="story-maker">
      <label className="field">
        <span>Title</span>
        <input value={draft.title} maxLength={120} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      </label>
      {field("situation", "Situation")}
      {field("task", "Task")}
      {field("action", "Action")}
      {field("result", "Result")}
      {draft.fillIns.length > 0 && (
        <div className="callout small">
          <b>Fill these in yourself</b> (the story only uses facts you gave):
          <ul>
            {draft.fillIns.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {state === "saved" ? (
        <p className="ok">
          Saved to your answer bank. <a href="#/account">Open it</a>
        </p>
      ) : (
        <div className="row">
          <button
            className="btn primary small"
            disabled={state === "saving"}
            onClick={async () => {
              setState("saving");
              setError(null);
              try {
                await api("/stories", {
                  body: { title: draft.title, situation: draft.situation, task: draft.task, action: draft.action, result: draft.result, tags: draft.tags },
                });
                setState("saved");
              } catch (err) {
                setError((err as Error).message);
                setState("idle");
              }
            }}
          >
            {state === "saving" ? "Saving…" : "Save to answer bank"}
          </button>
          <button className="link" onClick={onClose}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}

function RetakeResult({ retake, onAgain }: { retake: RetakeScore; onAgain: () => void }) {
  return (
    <div className="retake-result">
      {retake.question && <p className="muted">Retake of: {retake.question}</p>}
      <div className="delta-row">
        <Ring value={retake.originalScore} label="Before" />
        <span className={`delta ${retake.delta >= 0 ? "up" : "down"}`}>
          {retake.delta >= 0 ? "+" : ""}
          {retake.delta}
        </span>
        <Ring value={retake.newScore} label="Retake" />
      </div>
      <p>{retake.feedback}</p>
      {retake.improved.length > 0 && (
        <>
          <h3>Better this time</h3>
          <ul>{retake.improved.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </>
      )}
      {retake.stillToWork.length > 0 && (
        <>
          <h3>Still to work on</h3>
          <ul>{retake.stillToWork.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </>
      )}
      <button className="btn" onClick={onAgain}>
        Retry again
      </button>
    </div>
  );
}

export function ReportView({ data, sessionId, retake, onRetake, onCv, onTool, onNew }: Props) {
  const { report, limited, delivery } = data;
  const { me } = useMe();
  const paymentsOn = usePaymentsOn();
  const features = new Set<Feature>([...data.tier.features, ...(me?.features ?? [])]);
  const can = (f: Feature) => features.has(f);
  const [storyFor, setStoryFor] = useState<number | null>(null);
  const retakesLeft = me ? me.remaining.retakes : null;
  const w = report.weakest;
  const retakeLabel = retakesLeft === null ? "" : retakesLeft === 0 ? " (none left)" : ` (${retakesLeft} left)`;

  return (
    <main className="screen">
      <p className="eyebrow">Your report</p>
      <section className="card report-hero">
        <Ring value={report.overall} label="Overall" big />
        <div className="stack">
          <p className="lead">{report.summary}</p>
          <div className="bars">
            <Bar value={report.scores.clarity} label="Clarity" />
            <Bar value={report.scores.relevance} label="Relevance" />
            <Bar value={report.scores.confidence} label="Confidence" />
            <Bar value={report.scores.eyeContact} label="Eye contact" />
          </div>
          <p className="hint">{report.eyeContactNote}</p>
        </div>
      </section>

      <section className="grid2 pros-cons">
        <div className="card pros">
          <h3>What worked</h3>
          <ul>{report.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
        <div className="card cons">
          <h3>What to work on</h3>
          <ul>{report.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      </section>

      {limited && paymentsOn && (
        <section className="card upsell-card">
          <h2>{data.tier.taster ? "That was your free practice round" : "See every answer, scored"}</h2>
          <p>
            Starter (R29 a month) gives you 3 full interviews of up to 10 minutes, every answer scored, your weakest answer rewritten in your words and
            2 retakes. Pro adds Live voice, a stronger version of every answer, body language coaching, the salary coach and the interview-day pack.
          </p>
          <a className="btn primary big" href="#/pricing">
            See plans
          </a>
        </section>
      )}

      {w && (
        <section className="card weakest">
          <p className="eyebrow">Your weakest answer</p>
          <p className="q">
            <b style={{ color: PANEL[w.panelist].color }}>{PANEL[w.panelist].name}:</b> {w.question}
          </p>
          <blockquote>“{w.answerQuote}”</blockquote>
          <h3>Why it was weak</h3>
          <p>{w.whyWeak}</p>
          <h3>A stronger answer, in your words</h3>
          <p className="better">{w.betterAnswer}</p>
          {retake ? (
            <RetakeResult retake={retake} onAgain={() => onRetake()} />
          ) : (
            <button className="btn primary big" disabled={retakesLeft === 0} onClick={() => onRetake()}>
              Retry this question (2 min){retakeLabel}
            </button>
          )}
          {retakesLeft === 0 && <Upgrade>You've used this month's retakes.</Upgrade>}
        </section>
      )}

      {report.answers.length > 0 && (
        <section className="card">
          <h2>Every answer</h2>
          {!can("betterAnswers") && <Upgrade>Pro shows a stronger version of every answer, and lets you retake any of them.</Upgrade>}
          <ol className="answers">
            {report.answers.map((a, i) => (
              <li key={i} className="answer">
                <div className="row between">
                  <p className="q">
                    <b style={{ color: PANEL[a.panelist].color }}>{PANEL[a.panelist].name}:</b> {a.question}
                  </p>
                  <span className={`score ${a.score >= 75 ? "good" : a.score >= 55 ? "ok" : "bad"}`}>{a.score}</span>
                </div>
                <blockquote>“{a.answerQuote}”</blockquote>
                <p>{a.note}</p>
                {a.better && (
                  <details>
                    <summary>A stronger version</summary>
                    <p className="better">{a.better}</p>
                  </details>
                )}
                <div className="row">
                  {can("retakeAny") && (
                    <button className="btn small" disabled={retakesLeft === 0} onClick={() => onRetake(i)}>
                      Retake this one
                    </button>
                  )}
                  {can("answerBank") && storyFor !== i && (
                    <button className="btn small" onClick={() => setStoryFor(i)}>
                      Save as a STAR story
                    </button>
                  )}
                </div>
                {storyFor === i && <StoryMaker sessionId={sessionId} index={i} onClose={() => setStoryFor(null)} />}
              </li>
            ))}
          </ol>
        </section>
      )}

      {delivery ? <Delivery d={delivery} /> : !limited && <Upgrade>Pro counts your filler words and checks your pace, with the moments they happened.</Upgrade>}

      {report.bodyLanguage.length > 0 ? (
        <section className="card">
          <h3>Body language</h3>
          <ul className="moments">
            {report.bodyLanguage.map((b, i) => (
              <li key={i}>
                {typeof b.t === "number" && <span className="time">{mmss(b.t)}</span>} {b.note}
              </li>
            ))}
          </ul>
          <p className="hint">From still frames your browser sampled during the interview. They're not kept after the report.</p>
        </section>
      ) : (
        !limited && !can("bodyLanguage") && <Upgrade>Pro adds body language coaching with timestamps: eye contact, posture and framing.</Upgrade>
      )}

      {can("thankYou") && !limited && <ThankYou sessionId={sessionId} />}

      {!limited && (
        <section className="card tools">
          <h2>Get ready for the real one</h2>
          <div className="tool-grid">
            <button className="tool" onClick={onCv} disabled={!can("cvFixer")}>
              <b>Fix my CV for this job</b>
              <span>{can("cvFixer") ? `Side by side, with reasons. ${me ? `${me.remaining.cvFixes} left.` : ""}` : "Starter and up"}</span>
            </button>
            <button className="tool" onClick={() => onTool("cover")} disabled={!can("coverLetter")}>
              <b>Cover letter</b>
              <span>{can("coverLetter") ? "From your CV and your answers." : "Pro"}</span>
            </button>
            <button className="tool" onClick={() => onTool("salary")} disabled={!can("salaryCoach")}>
              <b>Salary coach</b>
              <span>{can("salaryCoach") ? "SA pay range, then negotiate with the CEO." : "Pro"}</span>
            </button>
            <button className="tool" onClick={() => onTool("daypack")} disabled={!can("dayPack")}>
              <b>Interview-day pack</b>
              <span>{can("dayPack") ? "Cheat sheet, directions and a safety check-in." : "Pro"}</span>
            </button>
          </div>
          {(!can("coverLetter") || !can("salaryCoach")) && <Upgrade>Cover letters, the salary coach and the interview-day pack are part of Pro, or the R25 Interview Day Pack.</Upgrade>}
        </section>
      )}

      <section className="actions">
        <button className="btn" onClick={onNew}>
          New interview
        </button>
        {can("progress") && (
          <a className="btn" href="#/account">
            My progress
          </a>
        )}
      </section>
    </main>
  );
}
