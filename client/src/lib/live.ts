import { FunctionResponseScheduling, GoogleGenAI, type LiveConnectConfig, type LiveServerMessage, type Session } from "@google/genai";
import { api } from "./api";
import { MicCapture, PcmPlayer, base64ToBytes, bytesToBase64 } from "./audio";
import { ANSWER_LIMIT_S, type InterviewController, type InterviewEvents, type InterviewMode } from "./controller";
import type { PanelistId, TranscriptTurn } from "../types";

interface TokenResponse {
  token: string;
  model: string;
  apiVersion: string;
  expiresAt: number;
  maxMinutes: number;
  /** Camera frames per second sent to Gemini Live. 0 = audio only (the default, to keep cost down). */
  videoFps?: number;
  config: LiveConnectConfig;
}

const PANELISTS = new Set<PanelistId>(["thandi", "sipho", "ceo"]);

/**
 * Real-time interview over the Gemini Live API. The browser connects straight to Gemini with a
 * short-lived, single-use token minted by our server, streams 16 kHz mic audio (and camera frames
 * only if the server allows video), and plays the panel's 24 kHz audio through the shared PcmPlayer.
 */
export class LiveInterview implements InterviewController {
  readonly kind = "live" as const;
  private session: Session | null = null;
  private tokenInfo: TokenResponse | null = null;
  private resumeHandle: string | null = null;
  private mic = new MicCapture();
  private turns: TranscriptTurn[] = [];
  private openPanel = -1;
  private openCandidate = -1;
  private speaker: PanelistId = "thandi";
  private answer: { start: number; interrupted: boolean; nextCheck: number } | null = null;
  private timers: number[] = [];
  private startedAt = 0;
  private ending = false;
  private finished = false;
  private reconnecting = false;
  private gotSetup = false;
  private wrapUpSent = false;

  constructor(
    private opts: {
      sessionId: string;
      mode: InterviewMode;
      /** Retake: which answer in the report to retake. */
      answerIndex?: number;
      stream: MediaStream;
      player: PcmPlayer;
      getFrame: () => string | null;
      events: InterviewEvents;
    },
  ) {}

  async start() {
    this.tokenInfo = await api<TokenResponse>("/live-token", { body: this.tokenBody() });
    await this.connect(false);
    this.startedAt = Date.now();
    this.opts.events.onStatus("Connected");
    await this.mic.start(this.opts.stream);
    this.mic.onChunk = (pcm, rms) => this.sendAudio(pcm, rms);

    const fps = this.tokenInfo.videoFps ?? 0;
    if (fps > 0) this.timers.push(window.setInterval(() => this.sendFrame(), Math.round(1000 / fps)));
    this.timers.push(window.setInterval(() => this.tick(), 500));
    this.send(
      this.opts.mode === "interview"
        ? "[CONTROL] The candidate is ready and can hear you. Start the interview now."
        : this.opts.mode === "negotiation"
          ? "[CONTROL] The candidate is ready. Start the negotiation now with your offer."
          : "[CONTROL] The candidate is ready. Start the retake now.",
    );
  }

  private tokenBody() {
    return { sessionId: this.opts.sessionId, mode: this.opts.mode, ...(this.opts.answerIndex !== undefined ? { answerIndex: this.opts.answerIndex } : {}) };
  }

  private async connect(resume: boolean) {
    if (!this.tokenInfo) throw new Error("No live token");
    const ai = new GoogleGenAI({ apiKey: this.tokenInfo.token, httpOptions: { apiVersion: this.tokenInfo.apiVersion } });
    const config: LiveConnectConfig = {
      ...this.tokenInfo.config,
      sessionResumption: resume && this.resumeHandle ? { handle: this.resumeHandle } : {},
    };
    this.gotSetup = false;
    let rejectSetup: (e: Error) => void = () => {};
    const setup = new Promise<void>((resolve, reject) => {
      rejectSetup = reject;
      const t = window.setTimeout(() => reject(new Error("The live connection didn't open in time.")), 12_000);
      const check = window.setInterval(() => {
        if (this.gotSetup) {
          window.clearTimeout(t);
          window.clearInterval(check);
          resolve();
        }
      }, 50);
    });
    void setup.catch(() => {});
    this.session = await ai.live.connect({
      model: this.tokenInfo.model,
      config,
      callbacks: {
        onmessage: (m) => this.onMessage(m),
        onerror: (e) => {
          console.warn("[live] error", e);
          rejectSetup(new Error("The live connection failed."));
        },
        onclose: (e) => {
          if (!this.gotSetup) rejectSetup(new Error(`The live connection closed (${e.code}${e.reason ? `: ${e.reason}` : ""}).`));
          else this.onClosed(e);
        },
      },
    });
    await setup;
  }

  private onClosed(e: CloseEvent) {
    if (this.finished || this.ending) return;
    console.warn("[live] closed", e.code, e.reason);
    void this.resume();
  }

  private async resume() {
    if (this.reconnecting || this.finished) return;
    this.reconnecting = true;
    this.opts.events.onStatus("Reconnecting…");
    try {
      try {
        await this.connect(true);
      } catch {
        // The token may be spent or expired: ask the server for a fresh one and resume the same conversation.
        this.tokenInfo = await api<TokenResponse>("/live-token", { body: this.tokenBody() });
        await this.connect(true);
      }
      if (!this.resumeHandle) this.send("[CONTROL] The connection dropped. Continue the interview where you left off.");
      this.opts.events.onStatus("Connected");
    } catch (err) {
      this.cleanup();
      this.opts.events.onFatal(err instanceof Error ? err : new Error("Lost the live connection."));
    } finally {
      this.reconnecting = false;
    }
  }

  private send(text: string) {
    this.session?.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true });
  }

  private sendAudio(pcm: Int16Array, rms: number) {
    if (!this.session || this.reconnecting || this.finished) return;
    // Half-duplex guard against the phone speaker echoing into the mic: while the panel talks,
    // only pass the mic through when the candidate is clearly speaking over it.
    const data = this.opts.player.playing && rms < 0.06 ? new Int16Array(pcm.length) : pcm;
    this.session.sendRealtimeInput({
      audio: { data: bytesToBase64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)), mimeType: "audio/pcm;rate=16000" },
    });
  }

  private sendFrame() {
    if (!this.session || this.reconnecting || this.finished) return;
    const frame = this.opts.getFrame();
    if (frame) this.session.sendRealtimeInput({ video: { data: frame, mimeType: "image/jpeg" } });
  }

  private emitTranscript() {
    this.opts.events.onTranscript(this.turns.map((t) => ({ ...t, text: t.text.replace(/\s+/g, " ").trim() })).filter((t) => t.text));
  }

  private appendPanel(text: string) {
    if (this.openPanel === -1 || this.turns[this.openPanel]?.speaker !== this.speaker) {
      this.turns.push({ speaker: this.speaker, text: "", t: Date.now() - this.startedAt });
      this.openPanel = this.turns.length - 1;
    }
    const turn = this.turns[this.openPanel];
    if (turn) turn.text += text;
    this.openCandidate = -1;
    this.answer = null;
    this.opts.events.onAnswerClock(null);
    this.emitTranscript();
  }

  private appendCandidate(text: string) {
    if (this.openCandidate === -1) {
      this.turns.push({ speaker: "candidate", text: "", t: Date.now() - this.startedAt });
      this.openCandidate = this.turns.length - 1;
      this.openPanel = -1;
      const now = Date.now();
      this.answer = { start: now, interrupted: false, nextCheck: now + 20_000 };
    }
    const turn = this.turns[this.openCandidate];
    if (turn) turn.text += text;
    this.emitTranscript();
  }

  private onMessage(m: LiveServerMessage) {
    if (m.setupComplete) this.gotSetup = true;
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) {
      this.resumeHandle = m.sessionResumptionUpdate.newHandle;
    }
    if (m.goAway) {
      // Gemini warns before it closes a long session; reconnect with the resumption handle.
      void this.resume();
    }
    if (m.toolCall?.functionCalls?.length) {
      for (const fc of m.toolCall.functionCalls) {
        const args = (fc.args ?? {}) as { panelist?: string };
        if (fc.name === "set_speaker" && args.panelist && PANELISTS.has(args.panelist as PanelistId)) {
          this.speaker = args.panelist as PanelistId;
          this.openPanel = -1;
          this.opts.events.onSpeaker(this.speaker);
        } else if (fc.name === "end_interview") {
          this.ending = true;
          void this.opts.player.waitIdle().then(() => window.setTimeout(() => this.finish(), 600));
        }
      }
      this.session?.sendToolResponse({
        functionResponses: m.toolCall.functionCalls.map((fc) => ({
          id: fc.id,
          name: fc.name,
          response: { result: "ok" },
          scheduling: FunctionResponseScheduling.SILENT,
        })),
      });
    }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.interrupted) {
      this.opts.player.stop();
    }
    for (const part of sc.modelTurn?.parts ?? []) {
      const d = part.inlineData;
      if (d?.data && d.mimeType?.startsWith("audio/")) {
        const rate = Number(/rate=(\d+)/.exec(d.mimeType)?.[1] ?? 24000);
        this.opts.player.enqueue(base64ToBytes(d.data), rate);
        this.opts.events.onSpeaker(this.speaker);
      }
    }
    if (sc.outputTranscription?.text) this.appendPanel(sc.outputTranscription.text);
    if (sc.inputTranscription?.text) this.appendCandidate(sc.inputTranscription.text);
    if (sc.turnComplete) {
      this.openPanel = -1;
      void this.opts.player.waitIdle().then(() => {
        if (!this.finished) this.opts.events.onSpeaker(null);
      });
    }
  }

  private tick() {
    if (this.finished) return;
    const now = Date.now();
    const maxMs = (this.tokenInfo?.maxMinutes ?? 10) * 60_000;
    const elapsed = now - this.startedAt;
    if (!this.wrapUpSent && elapsed > maxMs - 45_000) {
      this.wrapUpSent = true;
      this.send("[CONTROL] TIME_UP: time is almost up. Ask no new questions. Close now and call end_interview.");
    }
    if (elapsed > maxMs + 20_000) {
      this.finish();
      return;
    }
    const a = this.answer;
    if (!a || a.interrupted) return;
    const secs = (now - a.start) / 1000;
    this.opts.events.onAnswerClock(secs);
    if (secs >= ANSWER_LIMIT_S) {
      this.interrupt("time");
    } else if (now >= a.nextCheck) {
      a.nextCheck = now + 20_000;
      void this.checkRelevance();
    }
  }

  private async checkRelevance() {
    const question = [...this.turns].reverse().find((t) => t.speaker !== "candidate")?.text ?? "";
    const answer = this.openCandidate >= 0 ? (this.turns[this.openCandidate]?.text ?? "") : "";
    if (!question || answer.trim().split(/\s+/).length < 25) return;
    try {
      const v = await api<{ offTopic: boolean }>("/relevance", {
        body: { sessionId: this.opts.sessionId, question: question.slice(0, 2000), answerSoFar: answer.slice(-6000) },
      });
      if (v.offTopic && this.answer && !this.answer.interrupted) this.interrupt("off-topic");
    } catch {
      /* a failed check just means no early interruption */
    }
  }

  private interrupt(reason: "time" | "off-topic") {
    if (!this.answer) return;
    this.answer.interrupted = true;
    this.opts.events.onInterrupt(reason);
    this.send(
      reason === "time"
        ? `[CONTROL] INTERRUPT: the candidate has been answering for over ${ANSWER_LIMIT_S} seconds. The current panelist cuts in politely now.`
        : "[CONTROL] INTERRUPT: the candidate's answer has drifted off the question. The current panelist cuts in politely and steers them back.",
    );
  }

  finish() {
    if (this.finished) return;
    this.cleanup();
    this.opts.events.onSpeaker(null);
    this.opts.events.onAnswerClock(null);
    this.emitTranscript();
    this.opts.events.onEnd(this.turns.map((t) => ({ ...t, text: t.text.replace(/\s+/g, " ").trim() })).filter((t) => t.text));
  }

  private cleanup() {
    this.finished = true;
    this.timers.forEach((t) => window.clearInterval(t));
    this.timers = [];
    this.mic.stop();
    try {
      this.session?.close();
    } catch {
      /* ignore */
    }
    this.session = null;
  }

  stop() {
    this.cleanup();
    this.opts.player.stop();
  }
}
