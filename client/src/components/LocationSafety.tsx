import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../lib/api";
import { safeLinks, type LocationSafety as Data, type PinnedReport, type SafetyReport } from "../types";

const CATEGORY: Record<SafetyReport["category"], string> = {
  kidnapping: "Kidnapping",
  human_trafficking: "Human trafficking",
  fake_job_trap: "Fake job trap",
  hijacking: "Hijacking",
  robbery: "Robbery",
  assault: "Assault",
  murder: "Murder",
  other: "Incident",
};
const PROXIMITY: Record<SafetyReport["proximity"], string> = {
  same_building: "Same building",
  same_street: "Same street",
  same_area: "Same area",
};
const LEVEL = { low: "Few reports found", moderate: "Some reports found", high: "Many serious reports found", unknown: "Not enough found" } as const;

function distance(m: number) {
  return m < 1000 ? `${m} m away` : `${(m / 1000).toFixed(1)} km away`;
}

function ReportItem({ r }: { r: SafetyReport & { metres?: number; why?: string } }) {
  const link = safeLinks([r.source])[0];
  return (
    <li className={`incident sev${r.severity}`}>
      <div className="incident-head">
        <span className="tag">{CATEGORY[r.category]}</span>
        <span className="muted small">
          {r.date || "Date not given"} · {PROXIMITY[r.proximity]}
          {r.metres !== undefined ? ` · ${distance(r.metres)}` : ""}
        </span>
      </div>
      <p>{r.what}</p>
      {r.why && <p className="hint">{r.why}</p>}
      {link && (
        <a href={link.uri} target="_blank" rel="noopener noreferrer" className="small">
          {link.title || "Source"}
        </a>
      )}
    </li>
  );
}

function SafetyMap({ data }: { data: Extract<Data, { found: true }> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ref.current || !data.point) return;
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    import("../lib/safetyMap")
      .then(({ drawSafetyMap }) => {
        if (!cancelled && ref.current && data.point) cleanup = drawSafetyMap(ref.current, data.point, data.reports, data.geocoder === "osm");
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [data]);
  if (failed) return <p className="warn">The map couldn't load. The reports are listed below.</p>;
  return <div ref={ref} className="safety-map" role="img" aria-label={`Satellite map of ${data.point?.label ?? "the job location"}`} />;
}

export function LocationSafety({ sessionId, onTrap }: { sessionId: string; onTrap: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api<Data>("/location-safety", { body: { sessionId } })
      .then((d) => {
        if (cancelled) return;
        setData(d);
        if (d.found && d.trapAtAddress) onTrap();
      })
      .catch((e) => !cancelled && setError(e instanceof ApiError ? e.message : "The location check didn't work this time."));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, tries]);

  if (error)
    return (
      <section className="card">
        <p className="eyebrow">Location safety</p>
        <p className="warn">{error}</p>
        <button className="btn" onClick={() => setTries((t) => t + 1)}>
          Try again
        </button>
      </section>
    );
  if (!data)
    return (
      <section className="card loading-card" aria-busy="true">
        <p className="eyebrow">Location safety</p>
        <div className="row">
          <div className="spinner small" />
          <p className="muted">Finding the job on the map and checking news reports for the area…</p>
        </div>
        <div className="skeleton map-skeleton" />
      </section>
    );
  if (!data.found)
    return (
      <section className="card">
        <p className="eyebrow">Location safety</p>
        <p className="muted">The ad doesn't say where the job or interview is. Ask the employer for the exact address before you go.</p>
        <SafetyTips />
      </section>
    );

  const total = data.reports.length + data.unpinned.length;
  const in500 = data.reports.filter((r) => r.metres <= 500).length;
  const in2k = data.reports.filter((r) => r.metres <= 2000).length;
  const status = in500 > 0 ? "red" : in2k > 0 ? "amber" : "green";

  return (
    <section className="card safety">
      <div className="row between wrap">
        <div>
          <p className="eyebrow">Location safety</p>
          <h2>{data.point?.label ?? data.query}</h2>
        </div>
        {data.webChecked && data.crimeLevel && <span className={`pill ${status}`}>{LEVEL[data.crimeLevel]}</span>}
      </div>

      {data.trapAtAddress && (
        <div className="alert-box" role="alert">
          <strong>Reports link this address or street to kidnappings, trafficking or fake job interviews.</strong> Don't go alone. Check the company
          by calling the number on its official website, not the one in the ad.
        </div>
      )}

      {data.point ? (
        <>
          <SafetyMap data={data} />
          <div className="legend">
            <span>
              <i className="dot job" /> Job location
            </span>
            <span>
              <i className={`ring ${in500 ? "red" : "green"}`} /> 500 m: {in500} report{in500 === 1 ? "" : "s"}
            </span>
            <span>
              <i className={`ring dashed ${in2k ? "amber" : "green"}`} /> 2 km: {in2k} report{in2k === 1 ? "" : "s"}
            </span>
          </div>
          {!data.point.precise && <p className="hint">The ad names only an area, so the pin is the middle of that area.</p>}
        </>
      ) : (
        <p className="warn">Couldn't find "{data.query}" on the map.</p>
      )}

      {!data.webChecked ? (
        <p className="warn">The news search wasn't available, so crime reports for this place couldn't be checked this time.</p>
      ) : (
        <>
          {data.areaSummary && <p>{data.areaSummary}</p>}
          <p className="hint">
            Based on {total} report{total === 1 ? "" : "s"} found online. These are not official crime statistics, and not a verdict on the employer or the
            building.
          </p>
          {data.reports.length > 0 && (
            <>
              <h3>On the map</h3>
              <ul className="incidents">
                {[...data.reports]
                  .sort((a: PinnedReport, b: PinnedReport) => a.metres - b.metres)
                  .map((r, i) => (
                    <ReportItem key={i} r={r} />
                  ))}
              </ul>
            </>
          )}
          {data.unpinned.length > 0 && (
            <>
              <h3>Nearby, without an exact spot</h3>
              <ul className="incidents">
                {data.unpinned.map((r, i) => (
                  <ReportItem key={i} r={r} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <SafetyTips />
    </section>
  );
}

function SafetyTips() {
  return (
    <div className="callout">
      <h3>Before you go</h3>
      <ul>
        <li>Tell someone where you're going, who you're meeting and when you'll be back. Share your live location.</li>
        <li>Meet in a public place or a real office with a reception desk. Leave if they change the venue at the last minute.</li>
        <li>Call the company on the number from its official website to confirm the interview is real.</li>
        <li>Never pay a fee, hand over your ID book or bank card, or get into a car with a recruiter.</li>
      </ul>
      <p className="emergency">
        Emergency: <a href="tel:10111">10111</a> police · <a href="tel:112">112</a> from any mobile
      </p>
    </div>
  );
}
