/**
 * Plans, limits and the pure rules for using up a monthly allowance.
 * This file is the single source of truth: the server enforces it, and GET /api/plans sends it to the
 * pricing page, so what users see is always what the server allows.
 */

export type PlanId = "free" | "starter" | "pro" | "max";
export const PAID_PLANS = ["starter", "pro", "max"] as const;
export type PaidPlanId = (typeof PAID_PLANS)[number];

/** Things that are used up. Each is counted per calendar month (Africa/Johannesburg). */
export const COUNTERS = [
  "interviews",
  "liveInterviews",
  "retakes",
  "cvFixes",
  "coverLetters",
  "starDrafts",
  "dayPacks",
  "checkins",
  "salaryLookups",
  "negotiations",
  "safetyChecks",
] as const;
export type Counter = (typeof COUNTERS)[number];
export type Counts = Record<Counter, number>;

export type Feature =
  | "research" // company research brief before the interview
  | "deepDive" // questions to ask them, culture and challenges in full
  | "fullReport" // every answer scored, not just the overall score
  | "betterAnswers" // a stronger version of every answer (not just the weakest)
  | "retakeAny" // retake any question (Starter retakes the weakest one)
  | "progress" // score history and chart
  | "predictor" // likely questions for this job
  | "thankYou" // follow-up email draft
  | "deliveryStats" // filler words and pace
  | "bodyLanguage" // timestamped camera coaching
  | "panelStyles" // friendly / tough / stress panels and industry panels
  | "answerBank" // saved STAR stories
  | "salaryCoach" // salary range + negotiation practice
  | "dayPack" // interview-day cheat sheet + safety check-in
  | "coverLetter"
  | "cvFixer";

export interface Plan {
  id: PlanId;
  name: string;
  priceZar: number; // per month, what the buyer pays
  tagline: string;
  limits: Counts;
  /** Longest interview, in minutes. The live token expires and turn mode closes the panel at this time. */
  interviewMinutes: number;
  /** Most saved STAR stories at once. */
  storyCap: number;
  features: Feature[];
  /** Short lines for the pricing card, in the order shown. */
  highlights: string[];
}

const zero: Counts = Object.fromEntries(COUNTERS.map((c) => [c, 0])) as Counts;
const lim = (partial: Partial<Counts>): Counts => ({ ...zero, ...partial });

const STARTER_FEATURES: Feature[] = ["research", "fullReport", "progress", "predictor", "thankYou", "deliveryStats", "cvFixer"];
const PRO_FEATURES: Feature[] = [
  ...STARTER_FEATURES,
  "deepDive",
  "betterAnswers",
  "retakeAny",
  "bodyLanguage",
  "panelStyles",
  "answerBank",
  "salaryCoach",
  "dayPack",
  "coverLetter",
];

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    priceZar: 0,
    tagline: "Stay safe and try the live panel",
    limits: lim({ interviews: 1, liveInterviews: 1, safetyChecks: 5 }),
    interviewMinutes: 3,
    storyCap: 0,
    features: [],
    highlights: [
      "Fake job scam check and location safety map (5 a month)",
      "1 live panel practice a month, 3 minutes",
      "Your overall score and one tip",
      "Works in your phone's browser, nothing to install",
    ],
  },
  starter: {
    id: "starter",
    name: "Starter",
    priceZar: 29,
    tagline: "Practise properly for your next interview",
    limits: lim({ interviews: 3, retakes: 2, cvFixes: 2, safetyChecks: 6 }),
    interviewMinutes: 10,
    storyCap: 0,
    features: STARTER_FEATURES,
    highlights: [
      "3 full interviews a month, up to 10 minutes each (standard voice panel)",
      "Every answer scored, with filler words and speaking pace",
      "2 retakes of your weakest answer",
      "Company research brief and likely questions",
      "2 CV fixes tailored to the job, PDF download",
      "Progress chart and a thank-you email after each interview",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceZar: 59,
    tagline: "A full interview coach in your pocket",
    limits: lim({
      interviews: 6,
      liveInterviews: 1,
      retakes: 4,
      cvFixes: 4,
      coverLetters: 4,
      starDrafts: 8,
      dayPacks: 2,
      checkins: 4,
      salaryLookups: 2,
      negotiations: 2,
      safetyChecks: 6,
    }),
    interviewMinutes: 8,
    storyCap: 50,
    features: PRO_FEATURES,
    highlights: [
      "6 interviews a month, up to 8 minutes, 1 with the real-time live panel",
      "Friendly, tough or stress panels for tech, finance, retail, government and more",
      "A stronger version of every answer, and retakes of any question (4)",
      "Body language coaching with timestamps",
      "Company deep dive with questions to ask them",
      "CV fixer and cover letter (4 each)",
      "Answer bank: save your best answers as STAR stories",
      "Salary coach and 2 offer negotiation practice rounds",
      "Interview-day pack with a safety check-in to someone you trust",
    ],
  },
  max: {
    id: "max",
    name: "Max",
    priceZar: 149,
    tagline: "For an all-out job hunt",
    limits: lim({
      interviews: 12,
      liveInterviews: 3,
      retakes: 10,
      cvFixes: 8,
      coverLetters: 8,
      starDrafts: 20,
      dayPacks: 4,
      checkins: 8,
      salaryLookups: 5,
      negotiations: 5,
      safetyChecks: 20,
    }),
    interviewMinutes: 10,
    storyCap: 200,
    features: PRO_FEATURES,
    highlights: [
      "Everything in Pro",
      "12 interviews a month, up to 10 minutes, 3 with the live panel",
      "10 retakes, 8 CV fixes and 8 cover letters",
      "5 salary lookups and 5 negotiation rounds",
      "4 interview-day packs and 20 location safety checks",
    ],
  },
};

/** A once-off pack for one real interview coming up. Pack credits sit on top of any plan. */
export interface PackDef {
  id: "interview_pack";
  name: string;
  priceZar: number;
  days: number;
  credits: Partial<Counts>;
  interviewMinutes: number;
  highlights: string[];
}

export const PACK: PackDef = {
  id: "interview_pack",
  name: "Interview Day Pack",
  priceZar: 25,
  days: 30,
  credits: { interviews: 1, liveInterviews: 1, retakes: 1, cvFixes: 1, coverLetters: 1, dayPacks: 1, checkins: 1, safetyChecks: 3 },
  interviewMinutes: 10,
  highlights: [
    "Once-off, no subscription. Use it within 30 days",
    "1 live panel interview, up to 10 minutes, with the full report",
    "1 retake, 1 CV fix and 1 cover letter",
    "Interview-day pack and safety check-in",
    "Pro features while the pack is active",
  ],
};

export type ProductId = PaidPlanId | PackDef["id"];
export const PRODUCTS: ProductId[] = ["starter", "pro", "max", "interview_pack"];
export const productPrice = (p: ProductId) => (p === "interview_pack" ? PACK.priceZar : PLANS[p].priceZar);
export const productName = (p: ProductId) => (p === "interview_pack" ? PACK.name : `Interview Twin ${PLANS[p].name}`);

/* ------------------------------ account state ------------------------------ */

export interface Pack {
  id: string;
  expiresAt: number;
  left: Partial<Counts>;
}

export interface Account {
  plan: PlanId;
  /** active: renews; cancelled: runs until periodEnd; none: free. */
  status: "active" | "cancelled" | "none";
  /** Paid access ends at this time (ms). A few days of grace are added for late renewals. */
  periodEnd: number;
  source?: "payfast" | "admin";
  payfastToken?: string;
  packs: Pack[];
}

export const FREE_ACCOUNT: Account = { plan: "free", status: "none", periodEnd: 0, packs: [] };

/** The plan in force right now: a paid plan only until its period ends. */
export function effectivePlan(a: Account, now: number): Plan {
  if (a.plan !== "free" && a.periodEnd > now) return PLANS[a.plan];
  return PLANS.free;
}

export const livePacks = (a: Account, now: number) => a.packs.filter((p) => p.expiresAt > now);

/** Features in force: the plan's, plus Pro features while a pack is active. */
export function featuresOf(a: Account, now: number): Set<Feature> {
  const set = new Set(effectivePlan(a, now).features);
  if (livePacks(a, now).length > 0) for (const f of PRO_FEATURES) set.add(f);
  return set;
}

export function storyCapOf(a: Account, now: number) {
  const cap = effectivePlan(a, now).storyCap;
  return livePacks(a, now).length > 0 ? Math.max(cap, 20) : cap;
}

/** Month key in South African time, e.g. "2026-12". Allowances reset on the 1st at midnight SAST. */
export function monthKey(now: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit" }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  return `${y}-${m}`;
}

export type Decision =
  | { ok: true; from: "plan" }
  | { ok: true; from: "pack"; packId: string }
  | { ok: false; reason: string };

const LABEL: Record<Counter, string> = {
  interviews: "interviews",
  liveInterviews: "live panel interviews",
  retakes: "retakes",
  cvFixes: "CV fixes",
  coverLetters: "cover letters",
  starDrafts: "STAR story drafts",
  dayPacks: "interview-day packs",
  checkins: "safety check-ins",
  salaryLookups: "salary lookups",
  negotiations: "negotiation practice rounds",
  safetyChecks: "safety checks",
};

/**
 * Decides whether one unit of `counter` may be used. Plan allowance first, then the pack that
 * expires soonest. Pure: the store applies the result inside a transaction.
 */
export function decide(a: Account, used: Partial<Counts>, counter: Counter, now: number): Decision {
  const plan = effectivePlan(a, now);
  if ((used[counter] ?? 0) < plan.limits[counter]) return { ok: true, from: "plan" };
  const pack = livePacks(a, now)
    .filter((p) => (p.left[counter] ?? 0) > 0)
    .sort((x, y) => x.expiresAt - y.expiresAt)[0];
  if (pack) return { ok: true, from: "pack", packId: pack.id };
  const limit = plan.limits[counter];
  return {
    ok: false,
    reason:
      limit === 0
        ? `${capitalise(LABEL[counter])} aren't part of the ${plan.name} plan.`
        : `You've used all ${limit} ${LABEL[counter]} on the ${plan.name} plan this month.`,
  };
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What is left this month, plan and packs together. */
export function remaining(a: Account, used: Partial<Counts>, now: number): Counts {
  const plan = effectivePlan(a, now);
  const packs = livePacks(a, now);
  const out = {} as Counts;
  for (const c of COUNTERS) {
    const fromPacks = packs.reduce((n, p) => n + (p.left[c] ?? 0), 0);
    out[c] = Math.max(0, plan.limits[c] - (used[c] ?? 0)) + fromPacks;
  }
  return out;
}

/** Longest interview allowed for the next session. A pack interview gets the pack's length. */
export function minutesFor(a: Account, from: Decision, now: number): number {
  if (from.ok && from.from === "pack") return Math.max(PACK.interviewMinutes, effectivePlan(a, now).interviewMinutes);
  return effectivePlan(a, now).interviewMinutes;
}

/** Public copy of the plans for the pricing page. */
export function publicPlans() {
  return {
    plans: (["free", "starter", "pro", "max"] as PlanId[]).map((id) => {
      const p = PLANS[id];
      return { id, name: p.name, priceZar: p.priceZar, tagline: p.tagline, highlights: p.highlights, limits: p.limits, interviewMinutes: p.interviewMinutes, features: p.features };
    }),
    pack: { id: PACK.id, name: PACK.name, priceZar: PACK.priceZar, days: PACK.days, highlights: PACK.highlights, credits: PACK.credits },
  };
}
