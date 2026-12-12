import type { PanelistId, TranscriptTurn } from "../types";

export type InterviewMode = "interview" | "retake" | "negotiation";

export interface InterviewEvents {
  onSpeaker: (p: PanelistId | null) => void;
  onTranscript: (turns: TranscriptTurn[]) => void;
  onStatus: (s: string) => void;
  /** Seconds the candidate has been answering, or null when not answering. */
  onAnswerClock: (seconds: number | null) => void;
  onInterrupt: (reason: "time" | "off-topic") => void;
  onEnd: (turns: TranscriptTurn[]) => void;
  onFatal: (err: Error) => void;
}

export interface InterviewController {
  readonly kind: "live" | "turn";
  start(): Promise<void>;
  /** Ends the interview early (user pressed End). */
  finish(): void;
  /** Turn-based mode only: the candidate says they're done answering. */
  doneAnswering?(): void;
  stop(): void;
}

export const ANSWER_LIMIT_S = 60;
