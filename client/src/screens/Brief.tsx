import { useState } from "react";
import { api } from "../lib/api";
import { STYLES, INDUSTRIES, safeLinks, type ScamCheck, type SessionInfo } from "../types";

interface Predicted {
  questions: { question: string; why: string; tip: string }[];
}

/** Pro: likely questions for this job, from the ad, the research and the CV. */
function Predictor({ sessionId, allowed }: { sessionId: string; allowed: boolean }) {
  const [data, setData] = useState<Predicted | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!allowed) {
    return (
      <section className="card locked-card">
        <h3>Likely questions for this job</h3>
        <p className="hint">
          See the questions this panel is most likely to ask, with a tip for each. Part of Starter and up. <a href="#/pricing">See plans</a>
        </p>
      </section>
    );
  }
  return (
    <section className="card">
      <div className="row between">
        <h3>Likely questions for this job</h3>
        {!data && (
          <button
            className="btn small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                setData(await api<Predicted>("/predict", { body: { sessionId } }));
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Thinking…" : "Predict them"}
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {data && (
        <ol className="predicted">
          {data.questions.map((q, i) => (
            <li key={i}>
              <strong>{q.question}</strong>
              <p className="muted">{q.why}</p>
              <p>
                <b>Tip:</b> {q.tip}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
import { LocationSafety } from "../components/LocationSafety";

function ScamBanner({ check }: { check: ScamCheck }) {
  const label = { low: "Low scam risk", medium: "Some scam warning signs", high: "High scam risk" }[check.risk];
  return (
    <section className={`card scam ${check.risk}`} role={check.risk === "low" ? undefined : "alert"}>
      <p className="eyebrow">Job scam check</p>
      <div className="verdict">
        <h2>{label}</h2>
        <span className="stamp" aria-hidden>
          {check.risk === "low" ? "Checked" : check.risk === "medium" ? "Be careful" : "Warning"}
        </span>
      </div>
      <p>{check.summary}</p>
      {check.redFlags.length > 0 && (
        <>
          <h3>Warning signs</h3>
          <ul>
            {check.redFlags.map((f, i) => (
              <li key={i}>
                {f.quote && <q>{f.quote}</q>} {f.why}
              </li>
            ))}
          </ul>
        </>
      )}
      {check.checkedOut.length > 0 && (
        <>
          <h3>What checked out</h3>
          <ul>
            {check.checkedOut.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {!check.webChecked && (
        <p className="hint">The search service was busy, so this check used only the ad itself, without a web search.</p>
      )}
      {check.risk !== "low" && (
        <p className="hint">
          This is a risk signal, not a verdict. Real employers never ask you to pay for a job, training or a uniform, or for bank details before an interview.
        </p>
      )}
      {safeLinks(check.sources).length > 0 && (
        <details>
          <summary>Sources</summary>
          <ol>
            {safeLinks(check.sources).map((s) => (
              <li key={s.uri}>
                <a href={s.uri} target="_blank" rel="noopener noreferrer">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

export function Brief({ info, onContinue, onBack }: { info: SessionInfo; onContinue: () => void; onBack: () => void }) {
  const [locationTrap, setLocationTrap] = useState(false);
  const scam: ScamCheck | null = info.scamCheck
    ? locationTrap
      ? {
          ...info.scamCheck,
          risk: "high",
          summary: `${info.scamCheck.summary} News reports also link the job's address or street to kidnappings, trafficking or fake job interviews (see Location safety below).`,
        }
      : info.scamCheck
    : null;
  const risky = (scam && scam.risk !== "low") || locationTrap;
  const b = info.companyBrief;
  const list = (title: string, xs: string[]) =>
    xs.length > 0 && (
      <div>
        <h3>{title}</h3>
        <ul>
          {xs.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
    );
  return (
    <main className="screen">
      <header className="page-head">
        <p className="eyebrow">The panel's homework</p>
        <h1 className="title">{b ? b.companyName : info.role ? info.role.company : "Ready when you are"}</h1>
        {info.role && (
          <p className="lead">
            Role: <strong>{info.role.title}</strong>
            {info.role.mustAskCount > 0 && `. The organisation set ${info.role.mustAskCount} must-ask question${info.role.mustAskCount === 1 ? "" : "s"}.`}
          </p>
        )}
      </header>
      {scam && <ScamBanner check={scam} />}
      {info.scamCheckFailed && <p className="warn">The job scam check couldn't run this time.</p>}
      {info.researchError && <p className="warn">{info.researchError}</p>}
      {info.researchSkipped && (
        <p className="hint">
          {info.researchSkipped} <a href="#/pricing">See plans</a>
        </p>
      )}
      <div className="session-meta">
        <span className="pill">{info.transport === "live" ? "Live voice" : "Turn-by-turn voice"}</span>
        <span className="pill">{info.maxSessionMinutes} minutes</span>
        {info.style !== "standard" && <span className="pill">{STYLES.find((x) => x.id === info.style)?.label} panel</span>}
        {info.industry !== "general" && <span className="pill">{INDUSTRIES.find((x) => x.id === info.industry)?.label}</span>}
      </div>
      {info.taster && (
        <p className="callout small">
          This is your free practice round: {info.maxSessionMinutes} minutes, then the panel wraps up and you get your score.
        </p>
      )}
      {b ? (
        <section className="card brief">
          <p className="big-text">{b.whatTheyDo}</p>
          <div className="grid2">
            {list("Recent news", b.recentNews)}
            {list("Products", b.products)}
            {list("Values", b.values)}
            {list("Competitors", b.competitors)}
            {list("Challenges", b.challenges)}
          </div>
          {b.culture && (
            <div>
              <h3>Culture</h3>
              <p>{b.culture}</p>
            </div>
          )}
          <div className="callout">
            <h3>Expect questions like</h3>
            <ul>
              {b.homeworkQuestions.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          </div>
          {(b.whatTheyLookFor?.length || b.questionsToAsk?.length) ? (
            <div className="grid2">
              {list("What they look for", b.whatTheyLookFor ?? [])}
              {list("Smart questions to ask them", b.questionsToAsk ?? [])}
            </div>
          ) : (
            !info.features.includes("deepDive") && (
              <p className="hint">
                Pro adds a deep dive: what this company looks for and smart questions to ask them. <a href="#/pricing">See plans</a>
              </p>
            )
          )}
          {!b.webChecked && (
            <p className="hint">Not checked on the web: the search service was busy, so this brief comes from the ad alone.</p>
          )}
          {safeLinks(b.sources).length > 0 && (
            <div className="sources">
              <h3>Sources</h3>
              <ol>
                {safeLinks(b.sources).map((s) => (
                  <li key={s.uri}>
                    <a href={s.uri} target="_blank" rel="noopener noreferrer">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      ) : (
        !info.researchError && <p className="lead">The panel will work from the job ad and your CV.</p>
      )}
      <Predictor sessionId={info.sessionId} allowed={info.features.includes("predictor")} />
      <LocationSafety sessionId={info.sessionId} onTrap={() => setLocationTrap(true)} />
      <button className={`btn big ${risky ? "" : "primary"}`} onClick={onContinue}>
        {risky ? "Continue anyway" : "Meet the panel"}
      </button>
      {risky && (
        <button className="btn primary big" onClick={onBack}>
          Choose another job
        </button>
      )}
    </main>
  );
}
