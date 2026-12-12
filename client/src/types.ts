export type PanelistId = "thandi" | "sipho" | "ceo";
export type Speaker = PanelistId | "candidate";

export interface TranscriptTurn {
  speaker: Speaker;
  text: string;
  t?: number;
}

export const PANEL: Record<PanelistId, { name: string; role: string; color: string }> = {
  thandi: { name: "Thandi", role: "HR", color: "#ff7ab6" },
  sipho: { name: "Sipho", role: "Tech Lead", color: "#4fd1ff" },
  ceo: { name: "The CEO", role: "CEO", color: "#ffb020" },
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
}

export interface Report {
  overall: number;
  scores: { clarity: number; relevance: number; confidence: number; eyeContact: number };
  eyeContactNote: string;
  summary: string;
  strengths: string[];
  improvements: string[];
  weakest: { panelist: PanelistId; question: string; answerQuote: string; whyWeak: string; betterAnswer: string };
}

export interface RetakeScore {
  originalScore: number;
  newScore: number;
  delta: number;
  feedback: string;
  improved: string[];
  stillToWork: string[];
  newAnswer: string;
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
