import { randomBytes } from "node:crypto";
import { env } from "./env.js";
import type { CompanyBrief, Role, TranscriptTurn } from "./types.js";
import type { Report } from "./schemas.js";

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
}

const sessions = new Map<string, InterviewSession>();
const MAX_SESSIONS_PER_USER = 3;

function ttlMs() {
  // Interview time plus time to read the report, fix the CV and retake a question.
  return (env.MAX_SESSION_MINUTES + 45) * 60_000;
}

export function createSession(input: {
  uid: string;
  jobAd: string;
  cv: string;
  companyBrief: CompanyBrief | null;
  role: InterviewSession["role"];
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
