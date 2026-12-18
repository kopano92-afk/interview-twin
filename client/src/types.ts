export type PanelistId = "thandi" | "sipho" | "ceo";
export type Speaker = PanelistId | "candidate";

export interface TranscriptTurn {
  speaker: Speaker;
  text: string;
  t?: number;
}

export const PANEL: Record<PanelistId, { name: string; role: string; color: string }> = {
  // Clay, teal and brass: readable on the paper theme and in the dark interview room.
  thandi: { name: "Thandi", role: "HR", color: "#b5523b" },
  sipho: { name: "Sipho", role: "Tech Lead", color: "#2f6f73" },
  ceo: { name: "The CEO", role: "CEO", color: "#8a6520" },
};

export interface CompanyBrief {
  companyName: string;
  whatTheyDo: string;
  recentNews: string[];
  products: string[];
  values: string[];
  competitors: string[];
  culture: string;
  challenges: string[];
  homeworkQuestions: string[];
  questionsToAsk?: string[];
  whatTheyLookFor?: string[];
  sources: { title: string; uri: string }[];
  searchedAt: string;
  webChecked: boolean;
}

export interface SessionInfo {
  sessionId: string;
  companyBrief: CompanyBrief | null;
  researchError: string | null;
  scamCheck: ScamCheck | null;
  scamCheckFailed: boolean;
  role: { id: string; title: string; company: string; mustAskCount: number } | null;
  maxSessionMinutes: number;
  researchSkipped?: string | null;
  transport: "live" | "standard";
  plan: PlanId;
  taster: boolean;
  style: PanelStyle;
  industry: Industry;
  features: Feature[];
}

export type PlanId = "free" | "starter" | "pro" | "max";
export type Feature =
  | "research" | "deepDive" | "fullReport" | "betterAnswers" | "retakeAny" | "progress" | "predictor" | "thankYou"
  | "deliveryStats" | "bodyLanguage" | "panelStyles" | "answerBank" | "salaryCoach" | "dayPack" | "coverLetter" | "cvFixer";
export type Counter =
  | "interviews" | "liveInterviews" | "retakes" | "cvFixes" | "coverLetters" | "starDrafts" | "dayPacks" | "checkins"
  | "salaryLookups" | "negotiations" | "safetyChecks";
export type PanelStyle = "friendly" | "standard" | "tough" | "stress";
export type Industry = "general" | "tech" | "finance" | "retail" | "government" | "healthcare" | "hospitality" | "callcentre" | "engineering" | "graduate";

export const STYLES: { id: PanelStyle; label: string; hint: string }[] = [
  { id: "friendly", label: "Friendly", hint: "Warm and patient. Good for a first go." },
  { id: "standard", label: "Standard", hint: "Professional and fair, like most panels." },
  { id: "tough", label: "Tough", hint: "Pushes back on vague answers and asks for numbers." },
  { id: "stress", label: "Stress", hint: "Fast questions and challenges, to practise staying calm." },
];
export const INDUSTRIES: { id: Industry; label: string }[] = [
  { id: "general", label: "General" },
  { id: "tech", label: "Tech" },
  { id: "finance", label: "Finance and banking" },
  { id: "retail", label: "Retail" },
  { id: "government", label: "Public service" },
  { id: "healthcare", label: "Healthcare" },
  { id: "hospitality", label: "Hospitality" },
  { id: "callcentre", label: "Contact centre" },
  { id: "engineering", label: "Engineering and trades" },
  { id: "graduate", label: "Graduate, internship or learnership" },
];

export interface AnswerReview {
  panelist: PanelistId;
  question: string;
  answerQuote: string;
  score: number;
  note: string;
  better: string | null;
}

export interface Report {
  overall: number;
  scores: { clarity: number; relevance: number; confidence: number; eyeContact: number };
  eyeContactNote: string;
  summary: string;
  strengths: string[];
  improvements: string[];
  /** Null on the free plan's score-only report. */
  weakest: { panelist: PanelistId; question: string; answerQuote: string; whyWeak: string; betterAnswer: string } | null;
  answers: AnswerReview[];
  bodyLanguage: { frame: number; note: string; t?: number | null }[];
}

export interface DeliveryStats {
  answers: number;
  words: number;
  fillers: number;
  fillersPerMinute: number;
  wordsPerMinute: number | null;
  longestAnswerSeconds: number | null;
  topFillers: { word: string; count: number }[];
  moments: { t: number; word: string; context: string }[];
  tips: string[];
}

export interface ReportResponse {
  report: Report;
  transcript: TranscriptTurn[];
  limited: boolean;
  delivery: DeliveryStats | null;
  tier: { plan: PlanId; features: Feature[]; taster: boolean };
}

export interface RetakeScore {
  originalScore: number;
  newScore: number;
  delta: number;
  feedback: string;
  improved: string[];
  stillToWork: string[];
  newAnswer: string;
  question?: string;
}

export interface CvFix {
  candidateName: string;
  headline: string;
  contactLine: string;
  summary: string;
  experience: { title: string; organisation: string; dates: string; bullets: string[] }[];
  education: { qualification: string; institution: string; dates: string }[];
  skills: string[];
  extras: { heading: string; items: string[] }[];
  changes: { section: string; before: string; after: string; why: string }[];
  fillIns: { section: string; whatToAdd: string }[];
}

export interface RoleSummary {
  id: string;
  title: string;
  company: string;
  summary: string;
  questionCount: number;
  mustAskCount: number;
}

export interface Role {
  id: string;
  title: string;
  company: string;
  description: string;
  questions: { text: string; mustAsk: boolean }[];
  createdAt: string;
}

export const LIMITS = { JOB_AD: 20_000, CV: 20_000, PDF_BYTES: 5 * 1024 * 1024 };

export interface ScamCheck {
  risk: "low" | "medium" | "high";
  summary: string;
  redFlags: { quote: string; why: string }[];
  checkedOut: string[];
  sources: { title: string; uri: string }[];
  webChecked: boolean;
}

/** Only plain https links are ever rendered as clickable sources. */
export function safeLinks(sources: { title: string; uri: string }[]) {
  return sources.filter((s) => {
    try {
      return new URL(s.uri).protocol === "https:";
    } catch {
      return false;
    }
  });
}

export interface SafetyReport {
  date: string;
  what: string;
  category: "kidnapping" | "human_trafficking" | "fake_job_trap" | "hijacking" | "robbery" | "assault" | "murder" | "other";
  proximity: "same_building" | "same_street" | "same_area";
  place: string;
  source: { title: string; uri: string };
  severity: number;
  weight: number;
}

export interface PinnedReport extends SafetyReport {
  lat: number;
  lng: number;
  metres: number;
}

export type LocationSafety =
  | { found: false }
  | {
      found: true;
      query: string;
      point: { lat: number; lng: number; label: string; precise: boolean } | null;
      geocoder?: "google" | "osm";
      webChecked: boolean;
      areaSummary?: string;
      crimeLevel?: "low" | "moderate" | "high" | "unknown";
      reports: PinnedReport[];
      unpinned: (SafetyReport & { why: string })[];
      trapAtAddress?: boolean;
      checkedAt?: string;
    };

/** Formats seconds as m:ss. */
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
