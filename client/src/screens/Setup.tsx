import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { has, useMe } from "../lib/plan";
import { INDUSTRIES, LIMITS, STYLES, type Industry, type PanelStyle, type RoleSummary, type SessionInfo } from "../types";
import { PlansLink } from "../components/Paid";

export function Setup({
  onReady,
}: {
  onReady: (info: SessionInfo, cv: string) => void;
}) {
  const [source, setSource] = useState<"ad" | "role">("ad");
  const [jobAd, setJobAd] = useState("");
  const [cv, setCv] = useState("");
  const [roles, setRoles] = useState<RoleSummary[] | null>(null);
  const [roleId, setRoleId] = useState<string>("");
  const [research, setResearch] = useState(true);
  const [mode, setMode] = useState<"auto" | "live" | "standard">("auto");
  const [style, setStyle] = useState<PanelStyle>("standard");
  const [industry, setIndustry] = useState<Industry>("general");
  const { me } = useMe();
  const canResearch = has(me, "research");
  const canStyle = has(me, "panelStyles");
  const liveLeft = me ? me.remaining.liveInterviews : 0;
  const interviewsLeft = me ? me.remaining.interviews : null;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ roles: RoleSummary[] }>("/roles")
      .then((r) => setRoles(r.roles))
      .catch(() => setRoles([]));
  }, []);

  const onPdf = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy("Reading your PDF…");
    try {
      const { pdfToText } = await import("../lib/pdfText");
      setCv(await pdfToText(file));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const canStart =
    cv.trim().length >= 80 &&
    (source === "ad" ? jobAd.trim().length >= 30 : !!roleId);

  const start = async () => {
    setError(null);
    const doResearch = research && canResearch;
    setBusy(
      source === "ad"
        ? doResearch
          ? "Checking the ad for scams and researching the company…"
          : "Checking the ad for scams…"
        : doResearch
          ? "Researching the company and briefing the panel…"
          : "Briefing the panel…",
    );
    try {
      const extras = { research: doResearch, mode, style: canStyle ? style : "standard", industry: canStyle ? industry : "general" };
      const info = await api<SessionInfo>("/sessions", {
        body:
          source === "ad"
            ? { jobAd: jobAd.trim(), cv: cv.trim(), ...extras }
            : { roleId, cv: cv.trim(), ...extras },
      });
      onReady(info, cv.trim());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="screen mid">
      <header className="page-head">
        <p className="eyebrow">Before you go in</p>
        <h1 className="title">Set up your interview</h1>
        <p className="lead">
          Give the panel the job and your CV. The more detail you give them, the
          sharper their questions get.
        </p>
      </header>

      {me && (
        <div className={`plan-strip ${interviewsLeft === 0 ? "empty" : ""}`}>
          <span className={`plan-badge ${me.plan}`}>{me.planName}</span>
          <span>
            {interviewsLeft === 0
              ? "No practice interviews left this month."
              : me.plan === "free"
                ? `Free practice: ${me.interviewMinutes} minutes with the panel.`
                : `${interviewsLeft} interview${interviewsLeft === 1 ? "" : "s"} left this month, up to ${me.interviewMinutes} minutes each.`}
          </span>
          <PlansLink className="link">{me.plan === "max" ? "Plans" : "Get more"}</PlansLink>
        </div>
      )}

      <div className="grid2 setup-grid">
        <section className="card">
          <h2><span className="num">01</span>The job</h2>
          <div className="tabs" role="tablist">
            <button
              role="tab"
              aria-selected={source === "ad"}
              className={source === "ad" ? "on" : ""}
              onClick={() => setSource("ad")}
            >
              Paste a job ad
            </button>
            <button
              role="tab"
              aria-selected={source === "role"}
              className={source === "role" ? "on" : ""}
              onClick={() => setSource("role")}
            >
              Pick a company role{" "}
              {roles && roles.length > 0 ? `(${roles.length})` : ""}
            </button>
          </div>
          {source === "ad" ? (
            <>
              <textarea
                rows={8}
                placeholder="Paste the full job ad, including the company name."
                value={jobAd}
                maxLength={LIMITS.JOB_AD}
                onChange={(e) => setJobAd(e.target.value)}
              />
              <p className="count">
                {jobAd.length.toLocaleString()} /{" "}
                {LIMITS.JOB_AD.toLocaleString()}
              </p>
            </>
          ) : roles === null ? (
            <p className="hint">Loading roles…</p>
          ) : roles.length === 0 ? (
            <p className="hint">
              No organisation has added a role yet. Companies can add one on the
              For companies page.
            </p>
          ) : (
            <div className="role-list">
              {roles.map((r) => (
                <label
                  key={r.id}
                  className={`role-item ${roleId === r.id ? "on" : ""}`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={r.id}
                    checked={roleId === r.id}
                    onChange={() => setRoleId(r.id)}
                  />
                  <div>
                    <strong>{r.title}</strong>{" "}
                    <span className="muted">at {r.company}</span>
                    <p>
                      {r.summary}
                      {r.summary.length >= 280 ? "…" : ""}
                    </p>
                    {r.mustAskCount > 0 && (
                      <span className="pill">
                        {r.mustAskCount} must-ask question
                        {r.mustAskCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                </label>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2><span className="num">02</span>Your CV</h2>
            <label className="btn small">
              Upload PDF
              <input
                type="file"
                accept="application/pdf,.pdf"
                hidden
                onChange={(e) => void onPdf(e.target.files?.[0])}
              />
            </label>
          </div>
          <textarea
            rows={8}
            placeholder="Paste your CV as text, or upload a PDF (read on your device, never uploaded)."
            value={cv}
            maxLength={LIMITS.CV}
            onChange={(e) => setCv(e.target.value)}
          />
          <p className="count">
            {cv.length.toLocaleString()} / {LIMITS.CV.toLocaleString()}
          </p>
        </section>
      </div>

      <section className="card options">
        <h2><span className="num">03</span>How the panel runs</h2>
        <div className="grid3">
          <label className="field">
            <span>Voice</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="auto">{liveLeft > 0 ? "Live, if I have a Live interview left" : "Standard"}</option>
              <option value="live" disabled={liveLeft === 0}>
                Live conversation{liveLeft === 0 ? " (none left)" : ` (${liveLeft} left)`}
              </option>
              <option value="standard">Standard: the panel speaks, then you answer</option>
            </select>
          </label>
          <label className="field">
            <span>Panel style {!canStyle && <em className="lock">Pro</em>}</span>
            <select value={canStyle ? style : "standard"} disabled={!canStyle} onChange={(e) => setStyle(e.target.value as PanelStyle)}>
              {STYLES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
            <small className="hint">{STYLES.find((x) => x.id === (canStyle ? style : "standard"))?.hint}</small>
          </label>
          <label className="field">
            <span>Industry panel {!canStyle && <em className="lock">Pro</em>}</span>
            <select value={canStyle ? industry : "general"} disabled={!canStyle} onChange={(e) => setIndustry(e.target.value as Industry)}>
              {INDUSTRIES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={`check ${canResearch ? "" : "locked"}`}>
          <input
            type="checkbox"
            checked={research && canResearch}
            disabled={!canResearch}
            onChange={(e) => setResearch(e.target.checked)}
          />
          Research the company with Google Search so the panel asks about it
          {!canResearch && <em className="lock">Starter</em>}
        </label>
        {!canStyle && (
          <p className="hint">
            Friendly, tough and stress panels, and panels for your industry, come with Pro.<PlansLink />
          </p>
        )}
      </section>

      {error && <p className="error">{error}</p>}
      <button
        className="btn primary big"
        disabled={!canStart || !!busy || interviewsLeft === 0}
        onClick={() => void start()}
      >
        {busy ?? "Brief the panel"}
      </button>
      <p className="hint center">
        Your CV and answers are kept in memory for this session only. Video and
        audio are never stored. Plans that include progress keep your scores and the stories you save, until you delete them.
      </p>
    </main>
  );
}
