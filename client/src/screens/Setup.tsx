import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { LIMITS, type RoleSummary, type SessionInfo } from "../types";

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
    setBusy(
      source === "ad"
        ? "Checking the ad for scams and researching the company…"
        : research
          ? "Researching the company and briefing the panel…"
          : "Briefing the panel…",
    );
    try {
      const info = await api<SessionInfo>("/sessions", {
        body:
          source === "ad"
            ? { jobAd: jobAd.trim(), cv: cv.trim(), research }
            : { roleId, cv: cv.trim(), research },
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
      <div>
        <p className="eyebrow">Step 1</p>
        <h1 className="title">Set up your interview</h1>
        <p className="lead">
          Give the panel the job and your CV. The more detail, the sharper their
          questions.
        </p>
      </div>

      <div className="grid2 setup-grid">
        <section className="card">
          <h2>The job</h2>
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
              <p className="hint">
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
          <div className="row between">
            <h2>Your CV</h2>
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
          <p className="hint">
            {cv.length.toLocaleString()} / {LIMITS.CV.toLocaleString()}
          </p>
        </section>
      </div>

      <label className="check">
        <input
          type="checkbox"
          checked={research}
          onChange={(e) => setResearch(e.target.checked)}
        />
        Research the company with Google Search so the panel asks about it
      </label>

      {error && <p className="error">{error}</p>}
      <button
        className="btn primary big"
        disabled={!canStart || !!busy}
        onClick={() => void start()}
      >
        {busy ?? "Brief the panel"}
      </button>
      <p className="hint center">
        Your CV and answers are kept in memory for this session only. Video and
        audio are never stored.
      </p>
    </main>
  );
}
