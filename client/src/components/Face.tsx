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

/**
 * A 2D SVG face. Eyes blink at random intervals; the mouth opens with the real volume of the
 * panel's audio, read every animation frame from the Web Audio AnalyserNode.
 */
export function Face({ id, speaking, getLevel, compact }: Props) {
  const mouth = useRef<SVGEllipseElement>(null);
  const teeth = useRef<SVGRectElement>(null);
  const lids = useRef<SVGGElement>(null);
  const brows = useRef<SVGGElement>(null);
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
    <figure className={`face ${speaking ? "speaking" : ""} ${compact ? "compact" : ""}`} style={{ ["--accent" as string]: p.color }}>
      <svg viewBox="0 0 160 160" role="img" aria-label={`${p.name}${speaking ? ", speaking" : ""}`}>
        <circle cx="80" cy="80" r="78" className="face-ring" />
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
        <rect x="64" y="112" width="32" height="26" fill={skin} />
        <path d="M30 160 Q34 128 80 126 Q126 128 130 160 Z" fill={id === "ceo" ? "#22263a" : id === "sipho" ? "#1f5f75" : "#7a2a55"} />
        {id === "ceo" && <path d="M76 128 L84 128 L86 160 L74 160 Z" fill="#ffb020" />}
        <ellipse cx="80" cy="78" rx="40" ry="46" fill={skin} />
        <ellipse cx="40" cy="82" rx="6" ry="9" fill={skin} />
        <ellipse cx="120" cy="82" rx="6" ry="9" fill={skin} />
        {id === "thandi" && (
          <>
            <circle cx="40" cy="95" r="3.5" fill="#ffd36b" />
            <circle cx="120" cy="95" r="3.5" fill="#ffd36b" />
          </>
        )}
        {id === "sipho" && <path d="M42 62 Q46 30 80 30 Q114 30 118 62 Q112 44 80 42 Q48 44 42 62 Z" fill="#120c09" />}
        {id === "ceo" && <path d="M40 66 Q42 28 80 28 Q120 28 120 66 Q116 46 96 42 Q80 48 60 42 Q44 48 40 66 Z" fill="#9aa0aa" />}
        {/* brows */}
        <g ref={brows} stroke="#1a110c" strokeWidth="3.5" strokeLinecap="round" fill="none">
          <path d={id === "ceo" ? "M56 60 L72 62" : "M55 62 Q63 57 72 61"} />
          <path d={id === "ceo" ? "M104 60 L88 62" : "M105 62 Q97 57 88 61"} />
        </g>
        {/* eyes */}
        <g>
          <ellipse cx="64" cy="74" rx="7" ry="7.5" fill="#fff" />
          <ellipse cx="96" cy="74" rx="7" ry="7.5" fill="#fff" />
          <circle cx="64" cy="75" r="4" fill="#24150e" />
          <circle cx="96" cy="75" r="4" fill="#24150e" />
          <circle cx="65.5" cy="73.5" r="1.3" fill="#fff" />
          <circle cx="97.5" cy="73.5" r="1.3" fill="#fff" />
        </g>
        <g ref={lids} className="lids" fill={skin}>
          <rect x="55" y="65" width="18" height="18" />
          <rect x="87" y="65" width="18" height="18" />
        </g>
        {id === "sipho" && (
          <g stroke="#0b0b10" strokeWidth="2.5" fill="none">
            <rect x="53" y="65" width="22" height="18" rx="6" />
            <rect x="85" y="65" width="22" height="18" rx="6" />
            <path d="M75 72 L85 72" />
          </g>
        )}
        <path d="M80 80 Q76 92 80 95 Q84 96 85 93" stroke="#5a3520" strokeWidth="2" fill="none" strokeLinecap="round" />
        {/* mouth */}
        <ellipse ref={mouth} cx="80" cy="106" rx="11" ry="1.2" fill="#3b1010" />
        <rect ref={teeth} x="72" y="101" width="16" height="3.5" rx="1.5" fill="#fff" opacity="0" />
      </svg>
      <figcaption>
        <strong>{p.name}</strong>
        <span>{p.role}</span>
      </figcaption>
    </figure>
  );
}
