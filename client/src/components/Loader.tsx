import { PANEL } from "../types";

/** Full-page wait: three seats at the panel's table light up in turn. */
export function Loader({ label, hint }: { label?: string; hint?: string }) {
  return (
    <main className="screen narrow center" aria-busy="true">
      <div className="loader" role="status">
        <span className="seats" aria-hidden>
          {Object.values(PANEL).map((p) => (
            <i key={p.name} style={{ ["--tint" as string]: p.color }} />
          ))}
        </span>
        {label && <p className="lead">{label}</p>}
        {hint && <p className="hint">{hint}</p>}
      </div>
    </main>
  );
}
