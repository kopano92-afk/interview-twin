import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useMe } from "../lib/plan";
import { downloadTextPdf } from "../lib/textPdf";
import { safeLinks } from "../types";
import { CheckinList, type CheckinView } from "./Account";

function useAction<T>() {
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<T>) => {
    setBusy(true);
    setError(null);
    try {
      setData(await fn());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { data, setData, busy, error, run };
}

function Back({ onBack }: { onBack: () => void }) {
  return (
    <button className="link back" onClick={onBack}>
      ← Back to my report
    </button>
  );
}

/* --------------------------------- cover letter -------------------------------- */

interface Letter {
  greeting: string;
  paragraphs: string[];
  signOff: string;
  fillIns: string[];
}

export function CoverLetter({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const { data, busy, error, run } = useAction<Letter>();
  const { me } = useMe();
  const [copied, setCopied] = useState(false);
  const [edited, setEdited] = useState<string | null>(null);
  const text = edited ?? (data ? [data.greeting, "", ...data.paragraphs.flatMap((p) => [p, ""]), data.signOff].join("\n") : "");
  return (
    <main className="screen">
      <Back onBack={onBack} />
      <p className="eyebrow">Cover letter</p>
      <h1 className="title">A letter that sounds like you</h1>
      <p className="lead">Written from your CV, the job ad and what you said in the interview. It doesn't add experience you don't have.</p>
      {!data && (
        <button className="btn primary big" disabled={busy} onClick={() => void run(() => api<Letter>("/cover-letter", { body: { sessionId } }))}>
          {busy ? "Writing…" : `Write my cover letter${me ? ` (${me.remaining.coverLetters} left this month)` : ""}`}
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {data && (
        <>
          <section className="card">
            <label className="field">
              <span>Edit before you send it</span>
              <textarea
                rows={18}
                value={text}
                onChange={(e) => setEdited(e.target.value)}
              />
            </label>
            {data.fillIns.length > 0 && (
              <div className="callout small">
                <b>Fill these in before sending</b>
                <ul>
                  {data.fillIns.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <div className="row wrap">
            <button className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              className="btn primary"
              onClick={() =>
                downloadTextPdf(
                  "cover-letter.pdf",
                  text.split(/\n\s*\n/).flatMap((p) => [{ kind: "text" as const, text: p.trim() }, { kind: "space" as const }]),
                )
              }
            >
              Download PDF
            </button>
          </div>
        </>
      )}
    </main>
  );
}

/* ---------------------------------- salary coach --------------------------------- */

export interface SalaryResult {
  found: boolean;
  roleMatched: string;
  period: "month" | "year";
  low: number;
  mid: number;
  high: number;
  notes: string[];
  askFor: number;
  scripts: { situation: string; say: string }[];
  sources: { title: string; uri: string }[];
}

export interface NegotiationScore {
  score: number;
  outcome: string;
  didWell: string[];
  toImprove: string[];
  betterLine: string;
}

const zar = (n: number) => `R${Math.round(n).toLocaleString("en-ZA")}`;

export function SalaryCoach({
  sessionId,
  salary,
  onSalary,
  negotiation,
  onNegotiate,
  onBack,
}: {
  sessionId: string;
  salary: SalaryResult | null;
  onSalary: (s: SalaryResult) => void;
  negotiation: NegotiationScore | null;
  onNegotiate: () => void;
  onBack: () => void;
}) {
  const [city, setCity] = useState("");
  const [years, setYears] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { me } = useMe();

  const lookup = async () => {
    setBusy(true);
    setError(null);
    try {
      const y = years.trim() === "" ? undefined : Math.max(0, Math.min(50, Math.round(Number(years))));
      onSalary(await api<SalaryResult>("/salary", { body: { sessionId, city: city.trim(), ...(y !== undefined && !Number.isNaN(y) ? { yearsExperience: y } : {}) } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const span = salary && salary.found ? salary.high - salary.low || 1 : 1;
  const pos = (v: number) => (salary ? `${Math.max(0, Math.min(100, ((v - salary.low) / span) * 100))}%` : "0%");

  return (
    <main className="screen">
      <Back onBack={onBack} />
      <p className="eyebrow">Salary coach</p>
      <h1 className="title">Know your number</h1>
      <p className="lead">South African pay for this role, from sources you can check, then a 5-minute negotiation with the CEO.</p>

      {!salary && (
        <section className="card">
          <div className="grid2">
            <label className="field">
              <span>City (optional)</span>
              <input value={city} maxLength={80} placeholder="e.g. Johannesburg" onChange={(e) => setCity(e.target.value)} />
            </label>
            <label className="field">
              <span>Years of experience (optional)</span>
              <input inputMode="numeric" value={years} maxLength={2} onChange={(e) => setYears(e.target.value.replace(/\D/g, ""))} />
            </label>
          </div>
          <button className="btn primary big" disabled={busy} onClick={() => void lookup()}>
            {busy ? "Searching South African salary sources…" : `Find my range${me ? ` (${me.remaining.salaryLookups} left)` : ""}`}
          </button>
        </section>
      )}
      {error && <p className="error">{error}</p>}

      {salary && (
        <section className="card">
          {salary.found ? (
            <>
              <h2>
                {salary.roleMatched} <span className="muted">per {salary.period}</span>
              </h2>
              <div className="range">
                <div className="range-track">
                  <span className="range-mid" style={{ left: pos(salary.mid) }} />
                  <span className="range-ask" style={{ left: pos(salary.askFor) }} />
                </div>
                <div className="row between">
                  <span>{zar(salary.low)}</span>
                  <span className="muted">middle {zar(salary.mid)}</span>
                  <span>{zar(salary.high)}</span>
                </div>
              </div>
              <p className="big-text">
                Suggested ask: <span className="accent">{zar(salary.askFor)}</span> per {salary.period}
              </p>
            </>
          ) : (
            <p className="warn">I couldn't find enough sourced South African pay data for this role, so I won't guess a number. The scripts below still apply.</p>
          )}
          {salary.notes.length > 0 && (
            <ul>
              {salary.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          {salary.scripts.length > 0 && (
            <>
              <h3>What to say</h3>
              <dl className="scripts">
                {salary.scripts.map((s, i) => (
                  <div key={i}>
                    <dt>{s.situation}</dt>
                    <dd>“{s.say}”</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {safeLinks(salary.sources).length > 0 && (
            <details>
              <summary>Sources</summary>
              <ol>
                {safeLinks(salary.sources).map((s) => (
                  <li key={s.uri}>
                    <a href={s.uri} target="_blank" rel="noopener noreferrer">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </details>
          )}
          <p className="hint">Ranges are from web sources at the time of the search. Check the latest offer details before you rely on them.</p>
        </section>
      )}

      <section className="card">
        <h2>Practise the negotiation</h2>
        <p className="muted">The CEO makes you an offer a bit under the market middle. You have 5 minutes to negotiate. Stay polite and use numbers.</p>
        {negotiation && (
          <div className="retake-result">
            <p className="big-text">
              Score <span className="accent">{negotiation.score}</span>: {negotiation.outcome}
            </p>
            <div className="grid2">
              <div>
                <h3>You did well</h3>
                <ul>{negotiation.didWell.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
              <div>
                <h3>Try next time</h3>
                <ul>{negotiation.toImprove.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            </div>
            <p className="better">{negotiation.betterLine}</p>
          </div>
        )}
        <button className="btn primary big" onClick={onNegotiate} disabled={me?.remaining.negotiations === 0}>
          {negotiation ? "Negotiate again" : "Start negotiating"}
          {me ? ` (${me.remaining.negotiations} left)` : ""}
        </button>
      </section>
    </main>
  );
}

/* ------------------------------- interview-day pack ------------------------------ */

interface DayPackData {
  elevatorPitch: string;
  topStories: { prompt: string; points: string[] }[];
  companyFacts: string[];
  questionsToAsk: string[];
  watchOuts: string[];
  whatToBring: string[];
  directionsUrl: string | null;
  interviewAt: string | null;
}

const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function DayPack({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const { me } = useMe();
  const pack = useAction<DayPackData>();
  const [place, setPlace] = useState("");
  const [when, setWhen] = useState("");
  const [checkins, setCheckins] = useState<CheckinView[]>([]);
  const [emailAlerts, setEmailAlerts] = useState<boolean | null>(null);
  const [form, setForm] = useState({ userName: "", contactName: "", contactEmail: "", hours: "2" });
  const [ciBusy, setCiBusy] = useState(false);
  const [ciError, setCiError] = useState<string | null>(null);

  const loadCheckins = () =>
    api<{ checkins: CheckinView[]; emailAlerts: boolean }>("/checkins")
      .then((r) => {
        setCheckins(r.checkins);
        setEmailAlerts(r.emailAlerts);
      })
      .catch(() => setEmailAlerts(false));
  useEffect(() => {
    void loadCheckins();
  }, []);

  const startsAt = when ? new Date(when).getTime() : NaN;
  const d = pack.data;

  const pdf = () => {
    if (!d) return;
    downloadTextPdf("interview-day-cheat-sheet.pdf", [
      { kind: "title", text: "Interview-day cheat sheet" },
      ...(d.interviewAt ? [{ kind: "text" as const, text: `When: ${new Date(d.interviewAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}` }] : []),
      ...(place ? [{ kind: "text" as const, text: `Where: ${place}` }] : []),
      { kind: "heading", text: "My 30-second pitch" },
      { kind: "text", text: d.elevatorPitch },
      { kind: "heading", text: "Stories ready to tell" },
      ...d.topStories.flatMap((s) => [{ kind: "text" as const, text: s.prompt }, ...s.points.map((p) => ({ kind: "bullet" as const, text: p }))]),
      { kind: "heading", text: "About the company" },
      ...d.companyFacts.map((t) => ({ kind: "bullet" as const, text: t })),
      { kind: "heading", text: "Questions to ask them" },
      ...d.questionsToAsk.map((t) => ({ kind: "bullet" as const, text: t })),
      { kind: "heading", text: "Watch out for" },
      ...d.watchOuts.map((t) => ({ kind: "bullet" as const, text: t })),
      { kind: "heading", text: "Bring" },
      ...d.whatToBring.map((t) => ({ kind: "bullet" as const, text: t })),
    ]);
  };

  const shareText = encodeURIComponent(
    `I've got a job interview${place ? ` at ${place}` : ""}${Number.isFinite(startsAt) ? ` on ${new Date(startsAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}` : ""}. If you haven't heard from me ${form.hours} hours after it starts, please call me, and if you can't reach me, call SAPS on 10111.`,
  );

  return (
    <main className="screen">
      <Back onBack={onBack} />
      <p className="eyebrow">Interview-day pack</p>
      <h1 className="title">Walk in ready, walk out safe</h1>

      <section className="card">
        <div className="grid2">
          <label className="field">
            <span>Where is the interview? (optional)</span>
            <input value={place} maxLength={300} placeholder="Street address or building" onChange={(e) => setPlace(e.target.value)} />
          </label>
          <label className="field">
            <span>When? (optional)</span>
            <input type="datetime-local" value={when} min={toLocalInput(Date.now())} onChange={(e) => setWhen(e.target.value)} />
          </label>
        </div>
        {!d && (
          <button
            className="btn primary big"
            disabled={pack.busy}
            onClick={() =>
              void pack.run(() =>
                api<DayPackData>("/day-pack", {
                  body: { sessionId, interviewPlace: place.trim(), ...(Number.isFinite(startsAt) ? { interviewAt: new Date(startsAt).toISOString() } : {}) },
                }),
              )
            }
          >
            {pack.busy ? "Making your cheat sheet…" : `Make my cheat sheet${me ? ` (${me.remaining.dayPacks} left)` : ""}`}
          </button>
        )}
        {pack.error && <p className="error">{pack.error}</p>}
      </section>

      {d && (
        <section className="card cheat">
          <h2>Your 30-second pitch</h2>
          <p className="better">{d.elevatorPitch}</p>
          <div className="grid2">
            <div>
              <h3>Stories ready to tell</h3>
              {d.topStories.map((s, i) => (
                <div key={i}>
                  <b>{s.prompt}</b>
                  <ul>{s.points.map((p, j) => <li key={j}>{p}</li>)}</ul>
                </div>
              ))}
            </div>
            <div>
              <h3>About the company</h3>
              <ul>{d.companyFacts.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <h3>Questions to ask them</h3>
              <ul>{d.questionsToAsk.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <h3>Watch out for</h3>
              <ul>{d.watchOuts.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <h3>Bring</h3>
              <ul>{d.whatToBring.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          </div>
          <div className="row wrap">
            <button className="btn primary" onClick={pdf}>
              Download PDF
            </button>
            {d.directionsUrl && (
              <a className="btn" href={d.directionsUrl} target="_blank" rel="noopener noreferrer">
                Directions in Google Maps
              </a>
            )}
          </div>
        </section>
      )}

      <section className="card">
        <h2>Safety check-in</h2>
        <p className="muted">
          Tell us when you expect to be out. If you don't tap I'm safe within 30 minutes of that time, we email someone you trust with where you went.
        </p>
        <CheckinList list={checkins} onChange={() => void loadCheckins()} />
        {emailAlerts === false ? (
          <>
            <p className="warn">Email alerts aren't switched on for this app yet, so send your plans to someone you trust yourself.</p>
            <a className="btn" href={`https://wa.me/?text=${shareText}`} target="_blank" rel="noopener noreferrer">
              Share my plans on WhatsApp
            </a>
          </>
        ) : (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!Number.isFinite(startsAt)) {
                setCiError("Set when the interview starts above.");
                return;
              }
              if (!place.trim()) {
                setCiError("Add where the interview is above.");
                return;
              }
              setCiBusy(true);
              setCiError(null);
              try {
                await api("/checkins", {
                  body: {
                    userName: form.userName.trim(),
                    contactName: form.contactName.trim(),
                    contactEmail: form.contactEmail.trim(),
                    place: place.trim(),
                    startsAt,
                    expectedOutAt: startsAt + Number(form.hours) * 60 * 60_000,
                  },
                });
                await loadCheckins();
              } catch (err) {
                setCiError((err as Error).message);
              } finally {
                setCiBusy(false);
              }
            }}
          >
            <div className="grid2">
              <label className="field">
                <span>Your name (in the email)</span>
                <input required maxLength={80} value={form.userName} onChange={(e) => setForm({ ...form, userName: e.target.value })} />
              </label>
              <label className="field">
                <span>Expect to be out after</span>
                <select value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })}>
                  {["1", "2", "3", "4", "6"].map((h) => (
                    <option key={h} value={h}>
                      {h} hour{h === "1" ? "" : "s"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Trusted contact's name</span>
                <input required maxLength={80} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
              </label>
              <label className="field">
                <span>Their email</span>
                <input required type="email" maxLength={200} value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
              </label>
            </div>
            <p className="hint">Only ask someone who has agreed to look out for you. Their email is deleted a day after the check-in ends.</p>
            {ciError && <p className="error">{ciError}</p>}
            <button className="btn primary" disabled={ciBusy}>
              {ciBusy ? "Setting up…" : `Set up check-in${me ? ` (${me.remaining.checkins} left)` : ""}`}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
