import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Face } from "../components/Face";
import { PcmPlayer } from "../lib/audio";
import { FrameReservoir, captureFrame } from "../lib/camera";
import { LiveInterview } from "../lib/live";
import { TurnInterview } from "../lib/turnBased";
import { ANSWER_LIMIT_S, type InterviewController, type InterviewEvents, type InterviewMode } from "../lib/controller";
import { PANEL, type PanelistId, type TranscriptTurn } from "../types";

interface Props {
  sessionId: string;
  mode: InterviewMode;
  stream: MediaStream;
  maxMinutes: number;
  /** For a retake: which panelist asks. */
  focus?: PanelistId;
  onFinished: (result: { transcript: TranscriptTurn[]; frames: string[]; transport: "live" | "turn" }) => void;
  onCancel: () => void;
}

export function InterviewRoom({ sessionId, mode, stream, maxMinutes, focus, onFinished, onCancel }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const player = useMemo(() => new PcmPlayer(), []);
  const controller = useRef<InterviewController | null>(null);
  const frames = useRef(new FrameReservoir(12));
  const [speaker, setSpeaker] = useState<PanelistId | null>(null);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [status, setStatus] = useState("Connecting to the panel…");
  const [transport, setTransport] = useState<"live" | "turn">("live");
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
      if (f) frames.current.offer(f);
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
        onFinished({ transcript: t, frames: frames.current.all, transport: kind });
      },
      onFatal: (err) => {
        if (cancelled) return;
        if (kind === "live") {
          console.warn("[interview] live failed, switching to turn-based", err);
          void startTurn("The live connection dropped, so the panel switched to turn-by-turn mode.");
        } else {
          setError(err.message);
        }
      },
    });

    const startTurn = async (why: string) => {
      controller.current?.stop();
      setTransport("turn");
      setNotice(why);
      window.setTimeout(() => setNotice(null), 6000);
      const turn = new TurnInterview({ sessionId, mode, stream, player, maxMinutes, events: events("turn") });
      controller.current = turn;
      try {
        await turn.start();
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    };

    const live = new LiveInterview({
      sessionId,
      mode,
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

  const order: PanelistId[] = mode === "retake" && focus ? [focus] : ["thandi", "sipho", "ceo"];
  const limit = maxMinutes * 60;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <main className="room">
      <header className="room-top">
        <span className={`badge ${transport}`}>{transport === "live" ? "● LIVE" : "TURN BY TURN"}</span>
        <span className="muted">{status}</span>
        <span className="timer">
          {mmss(elapsed)} / {mmss(limit)}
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
          {answerSecs !== null && (
            <div className={`answer-clock ${answerSecs > ANSWER_LIMIT_S - 10 ? "hot" : ""}`}>
              <div style={{ width: `${Math.min(100, (answerSecs / ANSWER_LIMIT_S) * 100)}%` }} />
            </div>
          )}
        </div>
        <div className="captions" ref={captions} aria-live="polite">
          {turns.slice(-8).map((t, i) => (
            <p key={i} className={t.speaker === "candidate" ? "me" : "them"} style={t.speaker !== "candidate" ? { color: PANEL[t.speaker].color } : undefined}>
              <b>{t.speaker === "candidate" ? "You" : PANEL[t.speaker].name}:</b> {t.text}
            </p>
          ))}
          {turns.length === 0 && <p className="muted">The panel will greet you in a moment…</p>}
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
          {mode === "retake" ? "Finish retake" : "End interview"}
        </button>
      </footer>
    </main>
  );
}
