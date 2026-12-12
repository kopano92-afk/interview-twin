import { PANEL, type Report, type RetakeScore } from "../types";

function Ring({ value, label, big }: { value: number; label: string; big?: boolean }) {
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

interface Props {
  report: Report;
  retake: RetakeScore | null;
  onRetake: () => void;
  onCv: () => void;
  onNew: () => void;
}

export function ReportView({ report, retake, onRetake, onCv, onNew }: Props) {
  const w = report.weakest;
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

      <section className="grid2">
        <div className="card">
          <h3>What worked</h3>
          <ul>{report.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
        <div className="card">
          <h3>What to work on</h3>
          <ul>{report.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      </section>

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
          <div className="retake-result">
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
            <button className="btn" onClick={onRetake}>
              Retry again
            </button>
          </div>
        ) : (
          <button className="btn primary big" onClick={onRetake}>
            Retry this question (2 min)
          </button>
        )}
      </section>

      <section className="actions">
        <button className="btn primary big" onClick={onCv}>
          Fix my CV for this job
        </button>
        <button className="btn" onClick={onNew}>
          New interview
        </button>
      </section>
    </main>
  );
}
