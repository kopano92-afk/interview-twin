import { useState } from "react";
import { safeLinks, type ScamCheck, type SessionInfo } from "../types";
import { LocationSafety } from "../components/LocationSafety";

function ScamBanner({ check }: { check: ScamCheck }) {
  const label = { low: "Low scam risk", medium: "Some scam warning signs", high: "High scam risk" }[check.risk];
  return (
    <section className={`card scam ${check.risk}`} role={check.risk === "low" ? undefined : "alert"}>
      <p className="eyebrow">Job scam check</p>
      <h2>{label}</h2>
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
      <p className="eyebrow">The panel's homework</p>
      <h1 className="title">{b ? b.companyName : info.role ? info.role.company : "Ready when you are"}</h1>
      {info.role && (
        <p className="lead">
          Role: <strong>{info.role.title}</strong>
          {info.role.mustAskCount > 0 && ` · the organisation set ${info.role.mustAskCount} must-ask question${info.role.mustAskCount === 1 ? "" : "s"}`}
        </p>
      )}
      {scam && <ScamBanner check={scam} />}
      {info.scamCheckFailed && <p className="warn">The job scam check couldn't run this time.</p>}
      {info.researchError && <p className="warn">{info.researchError}</p>}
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
