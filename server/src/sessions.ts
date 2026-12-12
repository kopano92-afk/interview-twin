import { randomBytes } from "node:crypto";
import { env } from "./env.js";
import type { CompanyBrief, Role, TranscriptTurn } from "./types.js";
import type { Industry, PanelStyle, Report } from "./schemas.js";
import type { Feature, PlanId } from "./plans.js";
import type { ConsumeResult } from "./store.js";

/** What the user's plan allowed when this session started. Fixed for the session's life. */
export interface SessionTier {
  planId: PlanId;
  /** Longest the interview may run. */
  minutes: number;
  /** Main questions the panel aims for. */
  questions: number;
  /** "live" sessions may also fall back to turn-based; "standard" sessions are turn-based only. */
  transport: "live" | "standard";
  features: Feature[];
  style: PanelStyle;
  industry: Industry;
  /** True when this was the free taster: the panel closes by saying the free round is over. */
  taster: boolean;
}

/**
 * Interview sessions live in memory only. Nothing here is written to disk:
 * the job ad, CV and transcript are dropped when the session expires.
 */
export interface InterviewSession {
  id: string;
  uid: string;
  createdAt: number;
  expiresAt: number;
  jobAd: string;
  cv: string;
  companyBrief: CompanyBrief | null;
  role: Pick<Role, "id" | "title" | "company" | "questions"> | null;
  /** Transcript kept by the server for turn-based (fallback) mode, and the final transcript once a report is made. */
  transcript: TranscriptTurn[];
  questionCount: number;
  report: Report | null;
  liveTokensIssued: number;
  /** Retake transcript for turn-based mode. */
  retakeTranscript?: TranscriptTurn[];
  retakesUsed: number;
  /** Location safety result, kept so the page can be reopened without new searches. */
  locationSafety?: unknown;
  tier: SessionTier;
  /** What creating this session used, so it can be given back if the start fails. */
  credit: ConsumeResult | null;
  /** When the turn-based interview started (server clock), for the time limit. */
  turnStartedAt?: number;
  /** When the current turn-based retake or negotiation round started. */
  roundStartedAt?: number;
  /** Seconds into the interview of each frame sent with the report. */
  frameTimes?: number[];
  /** The answer being retaken (index into report.answers, or -1 for the weakest). */
  retakeTarget?: number;
  /** A retake or negotiation round is charged once, when it starts, and reset when it is scored. */
  retakeCharged?: boolean;
  negotiationCharged?: boolean;
  negotiationTranscript?: TranscriptTurn[];
  /** Results cached for the life of the session so asking twice never costs twice. */
  cache: { predict?: unknown; thankYou?: unknown; salary?: SalaryResult; dayPack?: unknown; cvFix?: unknown; coverLetter?: unknown };
}

export interface SalaryResult {
  found: boolean;
  roleMatched: string;
  period: "month" | "year";
  low: number;
  mid: number;
  high: number;
  notes: string[];
  askFor: number;
  scripts: { situation: string; say: string }[];
  sources: { title: string; uri: string }[];
}

const sessions = new Map<string, InterviewSession>();
const MAX_SESSIONS_PER_USER = 3;

function ttlMs() {
  // Interview time plus time for the report, CV fixer, retakes, salary coach and day pack.
  return (env.MAX_SESSION_MINUTES + 105) * 60_000;
}

export function createSession(input: {
  uid: string;
  jobAd: string;
  cv: string;
  companyBrief: CompanyBrief | null;
  role: InterviewSession["role"];
  tier: SessionTier;
  credit: ConsumeResult | null;
}): InterviewSession {
  const mine = [...sessions.values()].filter((s) => s.uid === input.uid).sort((a, b) => a.createdAt - b.createdAt);
  while (mine.length >= MAX_SESSIONS_PER_USER) {
    const oldest = mine.shift();
    if (oldest) sessions.delete(oldest.id);
  }
  const now = Date.now();
  const session: InterviewSession = {
    id: randomBytes(18).toString("base64url"),
    uid: input.uid,
    createdAt: now,
    expiresAt: now + ttlMs(),
    jobAd: input.jobAd,
    cv: input.cv,
    companyBrief: input.companyBrief,
    role: input.role,
    transcript: [],
    questionCount: 0,
    report: null,
    liveTokensIssued: 0,
    retakesUsed: 0,
    tier: input.tier,
    credit: input.credit,
    cache: {},
  };
  sessions.set(session.id, session);
  return session;
}

export class SessionError extends Error {
  constructor(
    message: string,
    public status = 404,
  ) {
    super(message);
  }
}

export function getSession(id: unknown, uid: string): InterviewSession {
  if (typeof id !== "string" || id.length > 64) throw new SessionError("Unknown interview session.");
  const s = sessions.get(id);
  if (!s || s.expiresAt < Date.now()) {
    if (s) sessions.delete(id);
    throw new SessionError("This interview session has expired. Please start a new one.");
  }
  if (s.uid !== uid) throw new SessionError("Unknown interview session.");
  return s;
}

export function deleteSession(id: string, uid: string) {
  const s = sessions.get(id);
  if (s && s.uid === uid) sessions.delete(id);
}

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) if (s.expiresAt < now) sessions.delete(id);
}, 60_000).unref();
