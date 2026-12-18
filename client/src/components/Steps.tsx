const STEPS = ["Job & CV", "Brief & safety", "Camera & mic", "Panel", "Report", "Improve"] as const;

const STAGE_STEP: Record<string, number> = {
  setup: 0,
  brief: 1,
  permissions: 2,
  interview: 3,
  scoring: 4,
  report: 4,
  retake: 5,
  negotiation: 5,
  cv: 5,
  tool: 5,
};

/** Shows where the candidate is in the flow, as a ruled progress line. */
export function Steps({ stage }: { stage: string }) {
  const current = STAGE_STEP[stage] ?? 0;
  return (
    <nav aria-label="Progress">
      <ol className="steps">
        {STEPS.map((label, i) => (
          <li key={label} className={i < current ? "done" : i === current ? "now" : ""} aria-current={i === current ? "step" : undefined}>
            <span className="n">{String(i + 1).padStart(2, "0")}</span>
            <span className="label">{label}</span>
            {i < current && <span className="sr-only">(done)</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
