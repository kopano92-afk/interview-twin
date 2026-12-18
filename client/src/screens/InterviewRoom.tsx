import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Face } from "../components/Face";
import { PcmPlayer } from "../lib/audio";
import { FrameReservoir, captureFrame } from "../lib/camera";
import { ApiError } from "../lib/api";
import { LiveInterview } from "../lib/live";
import { TurnInterview } from "../lib/turnBased";
import { ANSWER_LIMIT_S, type InterviewController, type InterviewEvents, type InterviewMode } from "../lib/controller";
import { PANEL, mmss, type PanelistId, type TranscriptTurn } from "../types";

interface Props {
  sessionId: string;
  mode: InterviewMode;
  stream: MediaStream;
  maxMinutes: number;
  /** "standard" sessions never open a Live connection (cheaper plans and the user's choice). */
  transport?: "live" | "standard";
  /** For a retake: which panelist asks. */
  focus?: PanelistId;
  /** For a retake of a specific answer (Pro): its index in the report. */
  answerIndex?: number;
  onFinished: (result: { transcript: TranscriptTurn[]; frames: string[]; frameTimes: number[]; transport: "live" | "turn" }) => void;
  onCancel: () => void;
}

export function InterviewRoom({ sessionId, mode, stream, maxMinutes, transport: wanted = "live", focus, answerIndex, onFinished, onCancel }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const player = useMemo(() => new PcmPlayer(), []);
  const controller = useRef<InterviewController | null>(null);
  const frames = useRef(new FrameReservoir(12));
  const [speaker, setSpeaker] = useState<PanelistId | null>(null);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [status, setStatus] = useState("Connecting to the panel…");
  const [transport, setTransport] = useState<"live" | "turn">(wanted === "live" ? "live" : "turn");
  const [notice, setNotice] = useState<string | null>(null);
  const [answerSecs, setAnswerSecs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const captions = useRef<HTMLDivElement>(null);
  const getLevel = useCallback(() => player.level(), [player]);

  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);

  useEffect(() => {
    captions.current?.scrollTo({ top: captions.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    const clock = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    // Sample frames for the eye contact score every 4 s (kept in browser memory only).
    const sampler = window.setInterval(() => {
      if (!video.current) return;
      const f = captureFrame(video.current, 512, 0.6);
      if (f) frames.current.offer(f, (Date.now() - started) / 1000);
    }, 4000);

    const events = (kind: "live" | "turn"): InterviewEvents => ({
      onSpeaker: (p) => !cancelled && setSpeaker(p),
      onTranscript: (t) => !cancelled && setTurns(t),
      onStatus: (s) => !cancelled && setStatus(s),
      onAnswerClock: (s) => !cancelled && setAnswerSecs(s),
      onInterrupt: (reason) => {
        if (cancelled) return;
        setNotice(reason === "time" ? "Over a minute: the panel is cutting in" : "Off topic: the panel is steering you back");
        window.setTimeout(() => setNotice(null), 4000);
      },
      onEnd: (t) => {
        if (cancelled) return;
        cancelled = true;
        onFinished({ transcript: t, frames: frames.current.all, frameTimes: frames.current.times, transport: kind });
      },
      onFatal: (err) => {
        if (cancelled) return;
        if (kind === "live" && !(err instanceof ApiError && err.upgrade)) {
          console.warn("[interview] live failed, switching to turn-based", err);
          void startTurn("The live connection dropped, so the panel switched to turn-by-turn mode.");
        } else {
          setError(err.message);
        }
      },
    });

    const startTurn = async (why: string | null) => {
      controller.current?.stop();
      setTransport("turn");
      if (why) {
        setNotice(why);
        window.setTimeout(() => setNotice(null), 6000);
      }
      const turn = new TurnInterview({ sessionId, mode, stream, player, maxMinutes, answerIndex, events: events("turn") });
      controller.current = turn;
      try {
        await turn.start();
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    };

    if (wanted === "standard") {
      void startTurn(null);
      return () => {
        cancelled = true;
        window.clearInterval(clock);
        window.clearInterval(sampler);
        controller.current?.stop();
      };
    }

    const live = new LiveInterview({
      sessionId,
      mode,
      answerIndex,
      stream,
      player,
      getFrame: () => (video.current ? captureFrame(video.current, 384, 0.5) : null),
      events: events("live"),
    });
    controller.current = live;
    live.start().catch((err: Error) => {
      if (cancelled) return;
      console.warn("[interview] live unavailable", err);
      live.stop();
      // A plan limit (no retakes left, for example) would stop turn-by-turn mode too.
      if (err instanceof ApiError && (err.upgrade || err.status === 409)) {
        setError(err.message);
        return;
      }
      void startTurn("Live mode isn't available right now, so the panel will go turn by turn.");
    });

    return () => {
      cancelled = true;
      window.clearInterval(clock);
      window.clearInterval(sampler);
      controller.current?.stop();
    };
    // Start once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const order: PanelistId[] = mode === "retake" && focus ? [focus] : mode === "negotiation" ? ["ceo"] : ["thandi", "sipho", "ceo"];
  const limit = maxMinutes * 60;

  return (
    <main className="room">
      <header className="room-top">
        <span className={`badge ${transport}`} title={transport === "live" ? "Real-time voice" : "The panel takes turns"}>
          {transport === "live" ? "Live" : "Turn by turn"}
        </span>
        <span className="status" role="status">{status}</span>
        <span className="timer" aria-label={`${mmss(elapsed)} of ${mmss(limit)} used`}>
          {mmss(elapsed)} <small>/ {mmss(limit)}</small>
        </span>
      </header>

      <section className={`panel ${order.length === 1 ? "solo" : ""}`}>
        {order.map((id) => (
          <Face key={id} id={id} speaking={speaker === id} getLevel={getLevel} />
        ))}
      </section>

      {notice && <div className="toast">{notice}</div>}

      <section className="room-bottom">
        <div className="self">
          <video ref={video} autoPlay playsInline muted />
          <span className="self-label">You</span>
          {answerSecs !== null && (
            <div className={`answer-clock ${answerSecs > ANSWER_LIMIT_S - 10 ? "hot" : ""}`}>
              <div style={{ width: `${Math.min(100, (answerSecs / ANSWER_LIMIT_S) * 100)}%` }} />
            </div>
          )}
        </div>
        <div className="captions" ref={captions} aria-live="polite">
          {turns.slice(-8).map((t, i) => (
            <p
              key={i}
              className={`line ${t.speaker === "candidate" ? "me" : "them"}`}
              style={t.speaker !== "candidate" ? { ["--tint" as string]: PANEL[t.speaker].color } : undefined}
            >
              <span className="who">{t.speaker === "candidate" ? "You" : PANEL[t.speaker].name}</span>
              <span className="said">{t.text}</span>
            </p>
          ))}
          {turns.length === 0 && <p className="muted">Settle in. The panel will open in a moment.</p>}
        </div>
      </section>

      {error && <p className="error">{error}</p>}

      <footer className="room-actions">
        {transport === "turn" && (
          <button className="btn" onClick={() => controller.current?.doneAnswering?.()}>
            I'm done answering
          </button>
        )}
        <button
          className="btn danger"
          onClick={() => {
            if (turns.some((t) => t.speaker === "candidate")) controller.current?.finish();
            else {
              controller.current?.stop();
              onCancel();
            }
          }}
        >
          {mode === "retake" ? "Finish retake" : mode === "negotiation" ? "End negotiation" : "End interview"}
        </button>
      </footer>
    </main>
  );
}
