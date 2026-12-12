export type PanelistId = "thandi" | "sipho" | "ceo";

export const PANELISTS: Record<PanelistId, { name: string; role: string; focus: string; voice: string }> = {
  thandi: {
    name: "Thandi",
    role: "Head of People (HR)",
    focus: "motivation, culture fit, teamwork, salary expectations",
    voice: "Kore",
  },
  sipho: {
    name: "Sipho",
    role: "Tech Lead",
    focus: "skills and problem solving from the job ad, with concrete examples",
    voice: "Puck",
  },
  ceo: {
    name: "The CEO",
    role: "Chief Executive Officer",
    focus: "big-picture thinking, ambition, judgement under pressure",
    voice: "Charon",
  },
};

export interface TranscriptTurn {
  speaker: "candidate" | PanelistId;
  text: string;
  /** Milliseconds since the interview started. */
  t?: number;
}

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
  /** Deep dive only. */
  questionsToAsk?: string[];
  whatTheyLookFor?: string[];
  sources: { title: string; uri: string }[];
  searchedAt: string;
  /** False when a backup model wrote this without web search. */
  webChecked: boolean;
}

export interface RoleQuestion {
  text: string;
  mustAsk: boolean;
}

export interface Role {
  id: string;
  title: string;
  company: string;
  description: string;
  questions: RoleQuestion[];
  createdAt: string;
  createdBy: string;
}

export interface ScamCheck {
  risk: "low" | "medium" | "high";
  summary: string;
  redFlags: { quote: string; why: string }[];
  checkedOut: string[];
  sources: { title: string; uri: string }[];
  /** False when a backup model checked it without web search. */
  webChecked: boolean;
}
