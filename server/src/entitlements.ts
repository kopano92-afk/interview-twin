import { env } from "./env.js";
import { SessionError } from "./sessions.js";
import { featuresOf, effectivePlan, storyCapOf, type Account, type Counter, type Feature } from "./plans.js";
import { store, type ConsumeResult } from "./store.js";

/** Adds a line about upgrading only while payments are switched on, so nobody is told to buy what can't be bought. */
export const upsell = (line: string) => (env.PAYMENTS_ENABLED ? ` ${line}` : "");

/** Sent as 402 with `upgrade: true` so the app can show the pricing page. */
export class PlanError extends SessionError {
  constructor(
    message: string,
    public feature?: Feature | Counter,
  ) {
    super(message, 402);
  }
}

const FEATURE_LABEL: Record<Feature, string> = {
  research: "Company research",
  deepDive: "The company deep dive",
  fullReport: "The full report",
  betterAnswers: "Stronger versions of every answer",
  retakeAny: "Retaking any question",
  progress: "The progress tracker",
  predictor: "Likely questions",
  thankYou: "The thank-you email",
  deliveryStats: "Filler word and pace stats",
  bodyLanguage: "Body language coaching",
  panelStyles: "Panel styles and industry panels",
  answerBank: "The answer bank",
  salaryCoach: "The salary coach",
  dayPack: "The interview-day pack",
  coverLetter: "Cover letters",
  cvFixer: "The CV fixer",
};

export async function accountOf(uid: string): Promise<Account> {
  return store().getAccount(uid);
}

export function hasFeature(a: Account, f: Feature, now = Date.now()) {
  return featuresOf(a, now).has(f);
}

/** Throws a 402 if the user's plan doesn't include `f`. */
export async function requireFeature(uid: string, f: Feature): Promise<Account> {
  const a = await accountOf(uid);
  if (!hasFeature(a, f)) {
    const plan = effectivePlan(a, Date.now());
    throw new PlanError(`${FEATURE_LABEL[f]} isn't part of the ${plan.name} plan.${upsell("Upgrade to use it.")}`, f);
  }
  return a;
}

/** Uses up one of each counter (all or nothing), or throws a 402 that explains the limit. */
export async function use(uid: string, counters: Counter[]): Promise<ConsumeResult & { ok: true }> {
  const r = await store().consume(uid, counters, Date.now());
  if (!r.ok) throw new PlanError(`${r.reason}${upsell("Upgrade or buy an Interview Day Pack for more.")}`, counters[0]);
  return r;
}

/** Runs `fn` after using up the counters, and gives them back if `fn` fails, so errors never cost the user. */
export async function withUsage<T>(uid: string, counters: Counter[], fn: () => Promise<T>): Promise<T> {
  const r = await use(uid, counters);
  try {
    return await fn();
  } catch (err) {
    await store().release(uid, r, Date.now());
    throw err;
  }
}

export async function storyCap(uid: string) {
  return storyCapOf(await accountOf(uid), Date.now());
}
