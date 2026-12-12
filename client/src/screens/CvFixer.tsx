import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { cvToPlainText } from "../lib/cvText";
import type { CvFix } from "../types";

/** Renders text with [ADD: ...] markers highlighted so missing facts stand out. */
function Marked({ text }: { text: string }) {
  const parts = text.split(/(\[ADD:[^\]]*\])/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\[ADD:/.test(p) ? (
          <mark key={i} className="fill">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function CvFixer({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const [data, setData] = useState<{ cv: CvFix; warnings: string[]; originalCv: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"side" | "changes">("side");

  useEffect(() => {
    api<{ cv: CvFix; warnings: string[]; originalCv: string }>("/cv-fix", { body: { sessionId } })
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [sessionId]);

  if (error)
    return (
      <main className="screen">
        <p className="error">{error}</p>
        <button className="btn" onClick={onBack}>
          Back to report
        </button>
      </main>
    );
  if (!data)
    return (
      <main className="screen narrow center">
        <div className="spinner" />
        <p className="lead">Tailoring your CV to this job, using only what you wrote and said…</p>
      </main>
    );

  const { cv, warnings, originalCv } = data;
  return (
    <main className="screen wide">
      <div className="row between wrap">
        <div>
          <p className="eyebrow">CV fixer</p>
          <h1 className="title">Your CV, tailored</h1>
        </div>
        <div className="row">
          <button className="btn" onClick={onBack}>
            Back
          </button>
          <button className="btn primary" onClick={() => void import("../lib/cvPdf").then((m) => m.downloadCvPdf(cv))}>
            Download PDF
          </button>
        </div>
      </div>

      {cv.fillIns.length > 0 && (
        <section className="card callout">
          <h3>Fill these in before you send it</h3>
          <ul>
            {cv.fillIns.map((f, i) => (
              <li key={i}>
                <b>{f.section}:</b> {f.whatToAdd}
              </li>
            ))}
          </ul>
          <p className="hint">They show as orange notes in the CV and the PDF. Nothing was made up to fill the gaps.</p>
        </section>
      )}
      {warnings.length > 0 && (
        <section className="card warn-card">
          <h3>Removed by the fact check</h3>
          <ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </section>
      )}

      <div className="tabs">
        <button className={tab === "side" ? "on" : ""} onClick={() => setTab("side")}>
          Side by side
        </button>
        <button className={tab === "changes" ? "on" : ""} onClick={() => setTab("changes")}>
          Every change explained ({cv.changes.length})
        </button>
      </div>

      {tab === "side" ? (
        <section className="side-by-side">
          <div className="card">
            <h3>Before</h3>
            <pre className="cv-text">{originalCv}</pre>
          </div>
          <div className="card new-cv">
            <h3>After</h3>
            <div className="cv-doc">
              <h2>
                <Marked text={cv.candidateName} />
              </h2>
              {cv.headline && (
                <p className="muted">
                  <Marked text={cv.headline} />
                </p>
              )}
              {cv.contactLine && (
                <p className="muted small">
                  <Marked text={cv.contactLine} />
                </p>
              )}
              <h4>Profile</h4>
              <p>
                <Marked text={cv.summary} />
              </p>
              {cv.experience.length > 0 && <h4>Experience</h4>}
              {cv.experience.map((e, i) => (
                <div key={i} className="cv-role">
                  <div className="row between">
                    <b>
                      <Marked text={`${e.title} · ${e.organisation}`} />
                    </b>
                    <span className="muted small">
                      <Marked text={e.dates} />
                    </span>
                  </div>
                  <ul>
                    {e.bullets.map((b, j) => (
                      <li key={j}>
                        <Marked text={b} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {cv.education.length > 0 && <h4>Education</h4>}
              {cv.education.map((e, i) => (
                <div key={i} className="row between">
                  <span>
                    <Marked text={`${e.qualification} · ${e.institution}`} />
                  </span>
                  <span className="muted small">
                    <Marked text={e.dates} />
                  </span>
                </div>
              ))}
              {cv.skills.length > 0 && (
                <>
                  <h4>Skills</h4>
                  <p>{cv.skills.join(" · ")}</p>
                </>
              )}
              {cv.extras.map((x, i) => (
                <div key={i}>
                  <h4>{x.heading}</h4>
                  <ul>
                    {x.items.map((it, j) => (
                      <li key={j}>
                        <Marked text={it} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <button className="btn small" onClick={() => void navigator.clipboard?.writeText(cvToPlainText(cv))}>
              Copy as text
            </button>
          </div>
        </section>
      ) : (
        <section className="changes">
          {cv.changes.map((c, i) => (
            <article key={i} className="card change">
              <p className="eyebrow">{c.section}</p>
              <div className="diff">
                <p className="old">
                  <Marked text={c.before} />
                </p>
                <p className="new">
                  <Marked text={c.after} />
                </p>
              </div>
              <p className="why">{c.why}</p>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
