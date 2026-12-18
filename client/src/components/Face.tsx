import { useEffect, useRef } from "react";
import { PANEL, type PanelistId } from "../types";

interface Props {
  id: PanelistId;
  speaking: boolean;
  /** Returns 0..1 loudness of the AI's audio right now (AnalyserNode). */
  getLevel: () => number;
  compact?: boolean;
}

const SKIN: Record<PanelistId, string> = { thandi: "#8d5a3b", sipho: "#6b4129", ceo: "#a8724e" };
const OUTFIT: Record<PanelistId, string> = { thandi: "#5b2a36", sipho: "#263f47", ceo: "#23232a" };

/**
 * A 2D SVG face. Eyes blink at random intervals; the mouth opens with the real volume of the
 * panel's audio, read every animation frame from the Web Audio AnalyserNode. A small level meter on
 * the name plate follows the same signal.
 */
export function Face({ id, speaking, getLevel, compact }: Props) {
  const mouth = useRef<SVGEllipseElement>(null);
  const teeth = useRef<SVGRectElement>(null);
  const lids = useRef<SVGGElement>(null);
  const brows = useRef<SVGGElement>(null);
  const meter = useRef<HTMLElement>(null);
  const speakingRef = useRef(speaking);
  speakingRef.current = speaking;

  // Mouth follows audio volume.
  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    const loop = () => {
      const target = speakingRef.current ? getLevel() : 0;
      smooth += (target - smooth) * (target > smooth ? 0.55 : 0.25);
      const open = 1.2 + smooth * 13;
      mouth.current?.setAttribute("ry", open.toFixed(2));
      mouth.current?.setAttribute("rx", (11 - smooth * 2.5).toFixed(2));
      teeth.current?.setAttribute("opacity", smooth > 0.25 ? "0.9" : "0");
      brows.current?.setAttribute("transform", `translate(0 ${(-smooth * 3).toFixed(2)})`);
      if (meter.current) meter.current.style.transform = `scaleX(${Math.min(1, smooth * 1.6).toFixed(3)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [getLevel]);

  // Idle blinking at random 2.5 to 6 second intervals, with the odd double blink.
  useEffect(() => {
    let t = 0;
    const blink = (then?: () => void) => {
      lids.current?.classList.add("closed");
      window.setTimeout(() => {
        lids.current?.classList.remove("closed");
        then?.();
      }, 130);
    };
    const schedule = () => {
      t = window.setTimeout(() => {
        if (Math.random() < 0.2) blink(() => window.setTimeout(() => blink(schedule), 160));
        else blink(schedule);
      }, 2500 + Math.random() * 3500);
    };
    schedule();
    return () => window.clearTimeout(t);
  }, []);

  const p = PANEL[id];
  const skin = SKIN[id];
  return (
    <figure className={`face ${speaking ? "speaking" : ""} ${compact ? "compact" : ""}`} style={{ ["--tint" as string]: p.color }}>
      <div className="portrait">
        <svg viewBox="0 0 160 160" role="img" aria-label={`${p.name}${speaking ? ", speaking" : ""}`}>
          <rect width="160" height="160" className="face-bg" />
          <circle cx="80" cy="70" r="62" className="face-glow" />
          {/* hair behind */}
          {id === "thandi" && (
            <g fill="#1d1410">
              {[...Array(11)].map((_, i) => {
                const a = (Math.PI * (i + 0.5)) / 11 + Math.PI;
                return <circle key={i} cx={80 + Math.cos(a) * 46} cy={70 + Math.sin(a) * 40} r="17" />;
              })}
              <circle cx="36" cy="88" r="15" />
              <circle cx="124" cy="88" r="15" />
            </g>
          )}
          <rect x="64" y="110" width="32" height="28" fill={skin} />
          <path d="M64 118 Q80 128 96 118 L96 124 Q80 132 64 124 Z" fill="#000" opacity="0.14" />
          <path d="M22 160 Q26 128 80 125 Q134 128 138 160 Z" fill={OUTFIT[id]} />
          {id === "ceo" && (
            <>
              <path d="M68 126 L80 146 L92 126 Z" fill="#efe8db" />
              <path d="M77 129 L83 129 L85 160 L75 160 Z" fill="#b38a3c" />
              <path d="M68 126 L80 146 L62 160 L54 130 Z M92 126 L80 146 L98 160 L106 130 Z" fill="#17171c" />
            </>
          )}
          {id === "sipho" && <path d="M68 126 L80 138 L92 126 L88 124 L80 131 L72 124 Z" fill="#e9e1d2" />}
          {id === "thandi" && <path d="M66 126 Q80 140 94 126" stroke="#d1a54a" strokeWidth="1.6" fill="none" />}
          <ellipse cx="80" cy="78" rx="40" ry="46" fill={skin} />
          <ellipse cx="40" cy="82" rx="6" ry="9" fill={skin} />
          <ellipse cx="120" cy="82" rx="6" ry="9" fill={skin} />
          {id === "thandi" && (
            <>
              <circle cx="40" cy="95" r="3.5" fill="#d1a54a" />
              <circle cx="120" cy="95" r="3.5" fill="#d1a54a" />
            </>
          )}
          {id === "sipho" && <path d="M42 62 Q46 30 80 30 Q114 30 118 62 Q112 44 80 42 Q48 44 42 62 Z" fill="#120c09" />}
          {id === "ceo" && <path d="M40 66 Q42 28 80 28 Q120 28 120 66 Q116 46 96 42 Q80 48 60 42 Q44 48 40 66 Z" fill="#a6a39c" />}
          {/* brows */}
          <g ref={brows} stroke="#1a110c" strokeWidth="3.2" strokeLinecap="round" fill="none">
            <path d={id === "ceo" ? "M56 60 L72 62" : "M55 62 Q63 57 72 61"} />
            <path d={id === "ceo" ? "M104 60 L88 62" : "M105 62 Q97 57 88 61"} />
          </g>
          {/* eyes */}
          <g>
            <ellipse cx="64" cy="74" rx="6.5" ry="7" fill="#fbf6ee" />
            <ellipse cx="96" cy="74" rx="6.5" ry="7" fill="#fbf6ee" />
            <circle cx="64" cy="75" r="3.8" fill="#24150e" />
            <circle cx="96" cy="75" r="3.8" fill="#24150e" />
            <circle cx="65.4" cy="73.6" r="1.2" fill="#fff" />
            <circle cx="97.4" cy="73.6" r="1.2" fill="#fff" />
          </g>
          <g ref={lids} className="lids" fill={skin}>
            <rect x="55" y="65" width="18" height="18" />
            <rect x="87" y="65" width="18" height="18" />
          </g>
          {id === "sipho" && (
            <g stroke="#141210" strokeWidth="2.4" fill="none">
              <rect x="53" y="65" width="22" height="18" rx="6" />
              <rect x="85" y="65" width="22" height="18" rx="6" />
              <path d="M75 72 L85 72" />
            </g>
          )}
          <path d="M80 80 Q76 92 80 95 Q84 96 85 93" stroke="#000" strokeOpacity="0.35" strokeWidth="2" fill="none" strokeLinecap="round" />
          {/* mouth */}
          <ellipse ref={mouth} cx="80" cy="106" rx="11" ry="1.2" fill="#3b1414" />
          <rect ref={teeth} x="72" y="101" width="16" height="3.5" rx="1.5" fill="#fff" opacity="0" />
        </svg>
      </div>
      <figcaption>
        <strong>{p.name}</strong>
        <span className="meter" aria-hidden>
          <i ref={meter} />
        </span>
        <span className="role">{p.role}</span>
      </figcaption>
    </figure>
  );
}
