import { z } from "zod";
import { LIMITS } from "./env.js";

const panelist = z.enum(["thandi", "sipho", "ceo"]);

/** Removes control characters and invisible bidi overrides that can hide text from a human reviewer. */
export function cleanText(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[\u202A-\u202E\u2066-\u2069\u200B-\u200F\uFEFF]/g, "")
    .replace(/\r\n?/g, "\n");
}
const clean = (max: number, min = 0, msg?: string) =>
  z
    .string()
    .transform((v) => cleanText(v).trim())
    .pipe(z.string().min(min, msg).max(max));
const score = z.number().int().min(0).max(100);
const shortText = (max: number) => clean(max, 1);

/* ----------------------------- request bodies ----------------------------- */

export const transcriptSchema = z
  .array(
    z.object({
      speaker: z.enum(["candidate", "thandi", "sipho", "ceo"]),
      text: clean(LIMITS.TRANSCRIPT_TURN_CHARS),
      t: z.number().int().min(0).max(4 * 60 * 60 * 1000).optional(),
    }),
  )
  .max(LIMITS.TRANSCRIPT_TURNS);

export const researchBody = z.object({
  jobAd: clean(LIMITS.JOB_AD_CHARS, 30, "Paste the full job ad."),
});

export const PANEL_STYLES = ["friendly", "standard", "tough", "stress"] as const;
export const INDUSTRIES = ["general", "tech", "finance", "retail", "government", "healthcare", "hospitality", "callcentre", "engineering", "graduate"] as const;
export type PanelStyle = (typeof PANEL_STYLES)[number];
export type Industry = (typeof INDUSTRIES)[number];

export const startSessionBody = z.object({
  jobAd: clean(LIMITS.JOB_AD_CHARS).optional().default(""),
  cv: clean(LIMITS.CV_CHARS, 80, "Paste your CV (at least a few lines)."),
  roleId: z.string().trim().max(32).optional(),
  research: z.boolean().optional().default(true),
  /** live: Gemini Live voice panel. standard: turn-based (cheaper). auto: live if the plan has a live interview left. */
  mode: z.enum(["auto", "live", "standard"]).default("auto"),
  style: z.enum(PANEL_STYLES).default("standard"),
  industry: z.enum(INDUSTRIES).default("general"),
});

export const interviewMode = z.enum(["interview", "retake", "negotiation"]);
export type InterviewMode = z.infer<typeof interviewMode>;

export const liveTokenBody = z.object({
  sessionId: z.string().max(64),
  mode: interviewMode.default("interview"),
  /** Retake: which answer from report.answers to retake. Default is the weakest answer. */
  answerIndex: z.number().int().min(0).max(30).optional(),
});

export const relevanceBody = z.object({
  sessionId: z.string().max(64),
  question: clean(2_000),
  answerSoFar: clean(6_000, 1),
});

export const turnStartBody = z.object({
  sessionId: z.string().max(64),
  mode: interviewMode.default("interview"),
  answerIndex: z.number().int().min(0).max(30).optional(),
});

export const turnAnswerBody = z.object({
  sessionId: z.string().max(64),
  mode: interviewMode.default("interview"),
  audioWavBase64: z
    .string()
    .min(1000, "That answer was too short to hear.")
    .max(LIMITS.ANSWER_AUDIO_BASE64_CHARS, "That answer is too long.")
    .regex(/^[A-Za-z0-9+/]+=*$/, "Audio must be base64."),
  cutOff: z.boolean().default(false),
});

const frameSchema = z
  .string()
  .max(LIMITS.FRAME_BASE64_CHARS)
  .regex(/^[A-Za-z0-9+/]+=*$/, "Frames must be base64 JPEG.");

export const reportBody = z.object({
  sessionId: z.string().max(64),
  transcript: transcriptSchema.optional(),
  frames: z.array(frameSchema).max(LIMITS.REPORT_FRAMES).default([]),
  /** Seconds since the interview started for each frame, for body language moments. */
  frameTimes: z.array(z.number().int().min(0).max(4 * 60 * 60)).max(LIMITS.REPORT_FRAMES).optional(),
});

export const retakeScoreBody = z.object({
  sessionId: z.string().max(64),
  transcript: transcriptSchema.optional(),
});

export const cvFixBody = z.object({ sessionId: z.string().max(64) });
export const sessionOnlyBody = z.object({ sessionId: z.string().max(64) });

export const storyDraftBody = z.object({ sessionId: z.string().max(64), answerIndex: z.number().int().min(0).max(30) });
export const storySaveBody = z.object({
  title: shortText(120),
  situation: clean(1_200, 1),
  task: clean(1_200, 1),
  action: clean(2_000, 1),
  result: clean(1_200, 1),
  tags: z.array(shortText(40)).max(8).default([]),
});

export const salaryBody = z.object({
  sessionId: z.string().max(64),
  city: clean(80).optional().default(""),
  yearsExperience: z.number().int().min(0).max(50).optional(),
});

export const negotiationScoreBody = z.object({ sessionId: z.string().max(64), transcript: transcriptSchema.optional() });

export const dayPackBody = z.object({
  sessionId: z.string().max(64),
  interviewAt: z.string().datetime({ offset: true }).optional(),
  interviewPlace: clean(300).optional().default(""),
});

export const checkinBody = z
  .object({
    contactName: shortText(80),
    contactEmail: z.string().trim().toLowerCase().email("Enter your contact's email address.").max(200),
    place: shortText(300),
    startsAt: z.number().int(),
    expectedOutAt: z.number().int(),
    userName: shortText(80),
  })
  .refine((b) => b.expectedOutAt > b.startsAt, { message: "The end time must be after the start time." })
  .refine((b) => b.expectedOutAt - b.startsAt <= 12 * 60 * 60_000, { message: "Keep a check-in under 12 hours." });

export const adminLoginBody = z.object({ passcode: z.string().min(1).max(200) });

export const createRoleBody = z.object({
  title: shortText(LIMITS.ROLE_TITLE_CHARS),
  company: shortText(LIMITS.ROLE_COMPANY_CHARS),
  description: clean(LIMITS.ROLE_DESCRIPTION_CHARS, 30, "Add a fuller job description."),
  questions: z
    .array(z.object({ text: shortText(LIMITS.ROLE_QUESTION_CHARS), mustAsk: z.boolean() }))
    .min(1, "Add at least one question.")
    .max(LIMITS.ROLE_MAX_QUESTIONS),
});

/* ------------------------------ model outputs ----------------------------- */

export const answerReviewSchema = z.object({
  panelist,
  question: z.string().min(1).max(1_000),
  answerQuote: z.string().min(1).max(2_000),
  score,
  note: z.string().min(1).max(500),
  better: z.string().min(1).max(2_000),
});

export const reportSchema = z.object({
  overall: score,
  scores: z.object({ clarity: score, relevance: score, confidence: score, eyeContact: score }),
  eyeContactNote: z.string().min(1).max(400),
  summary: z.string().min(1).max(800),
  strengths: z.array(z.string().min(1).max(300)).min(1).max(4),
  improvements: z.array(z.string().min(1).max(300)).min(1).max(4),
  weakest: z.object({
    panelist,
    question: z.string().min(1).max(1_000),
    answerQuote: z.string().min(1).max(2_000),
    whyWeak: z.string().min(1).max(800),
    betterAnswer: z.string().min(1).max(2_000),
  }),
  answers: z.array(answerReviewSchema).max(14),
  bodyLanguage: z.array(z.object({ frame: z.number().int().min(1).max(12), note: z.string().min(1).max(300) })).max(8),
});
export type Report = z.infer<typeof reportSchema>;
export type AnswerReview = z.infer<typeof answerReviewSchema>;

export const retakeScoreSchema = z.object({
  originalScore: score,
  newScore: score,
  feedback: z.string().min(1).max(800),
  improved: z.array(z.string().min(1).max(300)).max(4),
  stillToWork: z.array(z.string().min(1).max(300)).max(4),
});
export type RetakeScore = z.infer<typeof retakeScoreSchema>;

export const turnResultSchema = z.object({
  answerTranscript: z.string().max(6_000),
  nextSpeaker: panelist,
  kind: z.enum(["question", "follow_up", "interruption", "closing"]),
  text: z.string().min(1).max(1_200),
  interviewComplete: z.boolean(),
});
export type TurnResult = z.infer<typeof turnResultSchema>;

export const firstTurnSchema = z.object({
  nextSpeaker: panelist,
  text: z.string().min(1).max(1_200),
});

export const relevanceSchema = z.object({
  offTopic: z.boolean(),
  reason: z.string().max(300),
});

export const companyBriefModelSchema = z.object({
  companyName: z.string().min(1).max(160),
  whatTheyDo: z.string().min(1).max(1_200),
  recentNews: z.array(z.string().max(400)).max(6),
  products: z.array(z.string().max(200)).max(8),
  values: z.array(z.string().max(200)).max(8),
  competitors: z.array(z.string().max(120)).max(8),
  culture: z.string().max(800),
  challenges: z.array(z.string().max(300)).max(5),
  homeworkQuestions: z.array(z.string().max(400)).max(5),
  /** Deep dive (Pro): smart questions for the candidate to ask the panel at the end. */
  questionsToAsk: z.array(z.string().max(300)).max(6).default([]),
  /** Deep dive (Pro): what interviewers at this company tend to value, from what the search found. */
  whatTheyLookFor: z.array(z.string().max(300)).max(5).default([]),
});

export const cvFixSchema = z.object({
  candidateName: z.string().max(120),
  headline: z.string().max(200),
  contactLine: z.string().max(300),
  summary: z.string().min(1).max(1_200),
  experience: z
    .array(
      z.object({
        title: z.string().max(160),
        organisation: z.string().max(160),
        dates: z.string().max(80),
        bullets: z.array(z.string().min(1).max(400)).max(6),
      }),
    )
    .max(8),
  education: z
    .array(z.object({ qualification: z.string().max(200), institution: z.string().max(200), dates: z.string().max(80) }))
    .max(6),
  skills: z.array(z.string().min(1).max(80)).max(30),
  extras: z.array(z.object({ heading: z.string().max(60), items: z.array(z.string().min(1).max(300)).max(8) })).max(4),
  changes: z
    .array(
      z.object({
        section: z.string().max(80),
        before: z.string().max(1_200),
        after: z.string().max(1_200),
        why: z.string().min(1).max(500),
      }),
    )
    .max(20),
  fillIns: z.array(z.object({ section: z.string().max(80), whatToAdd: z.string().min(1).max(400) })).max(15),
});
export type CvFix = z.infer<typeof cvFixSchema>;

/**
 * Converts a zod schema into the JSON Schema subset that Gemini's responseJsonSchema accepts
 * (type, properties, required, items, enum, min/max, description).
 */
export function toGeminiJsonSchema(schema: z.ZodType): unknown {
  const raw = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  const allowed = new Set([
    "type",
    "properties",
    "required",
    "items",
    "enum",
    "minimum",
    "maximum",
    "minItems",
    "maxItems",
    "description",
  ]);
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (!allowed.has(k)) continue;
      if (k === "properties") {
        out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, clean(pv)]));
      } else {
        out[k] = clean(v);
      }
    }
    return out;
  };
  return clean(raw);
}

export const scamCheckModelSchema = z.object({
  risk: z.enum(["low", "medium", "high"]),
  summary: z.string().min(1).max(500),
  redFlags: z.array(z.object({ quote: z.string().max(400), why: z.string().min(1).max(400) })).max(8),
  checkedOut: z.array(z.string().max(300)).max(6),
});

/* ------------------------------ Pro feature outputs ----------------------------- */

export const predictSchema = z.object({
  questions: z
    .array(z.object({ question: z.string().min(1).max(400), why: z.string().min(1).max(300), tip: z.string().min(1).max(400) }))
    .min(3)
    .max(10),
});

export const thankYouSchema = z.object({ subject: z.string().min(1).max(150), body: z.string().min(1).max(2_500) });

export const coverLetterSchema = z.object({
  greeting: z.string().min(1).max(120),
  paragraphs: z.array(z.string().min(1).max(1_200)).min(2).max(5),
  signOff: z.string().min(1).max(120),
  fillIns: z.array(z.string().min(1).max(300)).max(8),
});

export const starSchema = z.object({
  title: z.string().min(1).max(120),
  situation: z.string().min(1).max(1_200),
  task: z.string().min(1).max(1_200),
  action: z.string().min(1).max(2_000),
  result: z.string().min(1).max(1_200),
  tags: z.array(z.string().min(1).max(40)).max(6),
  fillIns: z.array(z.string().min(1).max(300)).max(6),
});

export const salaryModelSchema = z.object({
  found: z.boolean(),
  roleMatched: z.string().max(200),
  currency: z.literal("ZAR").default("ZAR"),
  period: z.enum(["month", "year"]),
  low: z.number().min(0).max(100_000_000),
  mid: z.number().min(0).max(100_000_000),
  high: z.number().min(0).max(100_000_000),
  notes: z.array(z.string().max(400)).max(5),
  askFor: z.number().min(0).max(100_000_000),
  scripts: z.array(z.object({ situation: z.string().min(1).max(200), say: z.string().min(1).max(600) })).max(5),
});

export const negotiationScoreSchema = z.object({
  score,
  outcome: z.string().min(1).max(400),
  didWell: z.array(z.string().min(1).max(300)).max(4),
  toImprove: z.array(z.string().min(1).max(300)).max(4),
  betterLine: z.string().min(1).max(600),
});

export const dayPackSchema = z.object({
  elevatorPitch: z.string().min(1).max(800),
  topStories: z.array(z.object({ prompt: z.string().min(1).max(200), points: z.array(z.string().min(1).max(200)).max(4) })).max(4),
  companyFacts: z.array(z.string().min(1).max(300)).max(6),
  questionsToAsk: z.array(z.string().min(1).max(300)).max(5),
  watchOuts: z.array(z.string().min(1).max(300)).max(5),
  whatToBring: z.array(z.string().min(1).max(200)).max(8),
});
