import { ApiError, api } from "./api";
import { MicCapture, PcmPlayer, base64ToBytes, bytesToBase64, pcmToWav, speakWithBrowser } from "./audio";
import { ANSWER_LIMIT_S, type InterviewController, type InterviewEvents, type InterviewMode } from "./controller";
import type { PanelistId, TranscriptTurn } from "../types";

interface TurnResponse {
  speaker: PanelistId;
  kind: "question" | "follow_up" | "interruption" | "closing";
  text: string;
  audio: { pcmBase64: string; sampleRate: number } | null;
  interviewComplete: boolean;
  answerTranscript?: string;
  transcript?: TranscriptTurn[];
  provider?: "gemini" | "backup";
}

const SPEECH_RMS = 0.02;
const SILENCE_TO_SUBMIT_MS = 2200;
const NO_SPEECH_TIMEOUT_MS = 25_000;

/**
 * Fallback when the Live API can't connect: the browser records each answer (16 kHz WAV), the
 * server transcribes it and picks the panel's next line with the text model, then speaks it with
 * Gemini text-to-speech. Each panelist gets their own voice here.
 */
export class TurnInterview implements InterviewController {
  readonly kind = "turn" as const;
  private mic = new MicCapture();
  private chunks: Int16Array[] = [];
  private listening = false;
  private speechStart = 0;
  private lastSpeech = 0;
  private listenStart = 0;
  private loudChunks = 0;
  private busy = false;
  private finished = false;
  private turns: TranscriptTurn[] = [];
  private clock = 0;
  private startedAt = 0;

  constructor(
    private opts: {
      sessionId: string;
      mode: InterviewMode;
      answerIndex?: number;
      stream: MediaStream;
      player: PcmPlayer;
      maxMinutes: number;
      events: InterviewEvents;
    },
  ) {}

  async start() {
    await this.mic.start(this.opts.stream);
    this.mic.onChunk = (pcm, rms) => this.onChunk(pcm, rms);
    this.startedAt = Date.now();
    this.clock = window.setInterval(() => this.tick(), 250);
    this.opts.events.onStatus("Panel is getting ready…");
    const first = await api<TurnResponse>("/turn/start", {
      body: { sessionId: this.opts.sessionId, mode: this.opts.mode, ...(this.opts.answerIndex !== undefined ? { answerIndex: this.opts.answerIndex } : {}) },
    });
    this.turns = [{ speaker: first.speaker, text: first.text, t: 0 }];
    this.opts.events.onTranscript(this.turns);
    await this.speak(first);
    this.listen();
  }

  private async speak(r: TurnResponse) {
    if (this.finished) return;
    this.opts.events.onSpeaker(r.speaker);
    const who = r.speaker === "ceo" ? "The CEO" : r.speaker === "sipho" ? "Sipho" : "Thandi";
    const via = [r.provider === "backup" ? "backup AI" : "", r.audio ? "" : "browser voice"].filter(Boolean).join(" · ");
    this.opts.events.onStatus(`${who} is speaking${via ? ` (${via})` : ""}`);
    if (r.audio) {
      this.opts.player.enqueue(base64ToBytes(r.audio.pcmBase64), r.audio.sampleRate);
      await this.opts.player.waitIdle();
    } else {
      await speakWithBrowser(r.text, r.speaker);
    }
    this.opts.events.onSpeaker(null);
  }

  private listen() {
    if (this.finished) return;
    this.chunks = [];
    this.loudChunks = 0;
    this.speechStart = 0;
    this.lastSpeech = 0;
    this.listenStart = Date.now();
    this.listening = true;
    this.opts.events.onStatus("Your turn: answer out loud");
  }

  private onChunk(pcm: Int16Array, rms: number) {
    if (!this.listening) return;
    this.chunks.push(pcm);
    const now = Date.now();
    if (rms > SPEECH_RMS) {
      this.loudChunks++;
      this.lastSpeech = now;
      if (!this.speechStart && this.loudChunks >= 3) this.speechStart = now;
    }
  }

  private tick() {
    if (this.finished) return;
    const now = Date.now();
    if (now - this.startedAt > this.opts.maxMinutes * 60_000 + 30_000) {
      this.finish();
      return;
    }
    if (!this.listening) return;
    if (this.speechStart) {
      const secs = (now - this.speechStart) / 1000;
      this.opts.events.onAnswerClock(secs);
      if (secs >= ANSWER_LIMIT_S) {
        this.opts.events.onInterrupt("time");
        void this.submit(true);
      } else if (now - this.lastSpeech > SILENCE_TO_SUBMIT_MS) {
        void this.submit(false);
      }
    } else if (now - this.listenStart > NO_SPEECH_TIMEOUT_MS) {
      void this.submit(false);
    }
  }

  doneAnswering() {
    if (this.listening) void this.submit(false);
  }

  private async submit(cutOff: boolean) {
    if (this.busy || this.finished) return;
    this.busy = true;
    this.listening = false;
    this.opts.events.onAnswerClock(null);
    this.opts.events.onStatus("The panel is thinking…");
    try {
      const wav = pcmToWav(this.chunks, 16000);
      this.chunks = [];
      const r = await api<TurnResponse>("/turn/answer", {
        body: { sessionId: this.opts.sessionId, mode: this.opts.mode, audioWavBase64: bytesToBase64(wav), cutOff },
      });
      if (r.transcript) {
        this.turns = r.transcript;
        this.opts.events.onTranscript(this.turns);
      }
      await this.speak(r);
      if (r.interviewComplete) this.finish();
      else this.listen();
    } catch (err) {
      // The server ends the round when its time limit has passed: that's a normal finish, not an error.
      if (err instanceof ApiError && err.status === 409) {
        this.finish();
        return;
      }
      this.cleanup();
      this.opts.events.onFatal(err instanceof Error ? err : new Error("The interview stopped."));
    } finally {
      this.busy = false;
    }
  }

  finish() {
    if (this.finished) return;
    this.cleanup();
    this.opts.events.onSpeaker(null);
    this.opts.events.onEnd(this.turns);
  }

  private cleanup() {
    this.finished = true;
    this.listening = false;
    window.clearInterval(this.clock);
    this.mic.stop();
  }

  stop() {
    this.cleanup();
    this.opts.player.stop();
    window.speechSynthesis?.cancel();
  }
}
