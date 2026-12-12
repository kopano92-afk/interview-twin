import { randomBytes } from "node:crypto";
import { getFirestore, FieldValue, type Firestore, type DocumentData } from "firebase-admin/firestore";
import "./auth.js"; // initialises firebase-admin
import { FREE_ACCOUNT, PLANS, decide, monthKey, type Account, type Counter, type Counts, type Pack, type PlanId } from "./plans.js";

/**
 * Everything the server keeps between requests. Firestore in production (via firebase-admin,
 * so browsers never touch it: see firestore.rules). An in-memory version backs the offline checks.
 *
 * What is stored, and nothing more:
 * - account: plan, renewal status, PayFast subscription token, pack credits
 * - usage counters per month
 * - progress history: date, label, scores (no answers, CV or audio)
 * - answer bank: STAR stories the user chose to save
 * - safety check-ins: deleted when the user checks out, or 24 hours after an alert
 * - checkouts and PayFast notification ids, for billing records and to ignore repeats
 */

export interface HistoryEntry {
  id: string;
  at: number;
  label: string;
  mode: "live" | "standard";
  minutes: number;
  overall: number;
  scores: { clarity: number; relevance: number; confidence: number; eyeContact: number };
  fillerPerMin?: number;
  wordsPerMin?: number;
}

export interface Story {
  id: string;
  at: number;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  tags: string[];
}

export interface Checkin {
  id: string;
  uid: string;
  userName: string;
  contactName: string;
  contactEmail: string;
  place: string;
  startsAt: number;
  expectedOutAt: number;
  alertAt: number | null;
  status: "active" | "alerted";
  purgeAt: number | null;
  createdAt: number;
}

export interface Checkout {
  id: string;
  uid: string;
  product: string;
  amount: string; // "59.00"
  createdAt: number;
  status: "pending" | "paid" | "failed";
}

export interface UsedPart {
  counter: Counter;
  from: "plan" | "pack";
  packId?: string;
}
export type ConsumeResult = { ok: true; parts: UsedPart[]; fromPack: boolean } | { ok: false; reason: string };

export interface Store {
  getAccount(uid: string): Promise<Account>;
  getUsage(uid: string, now: number): Promise<Partial<Counts>>;
  /** Uses one of each counter, all or nothing, inside one transaction. */
  consume(uid: string, counters: Counter[], now: number): Promise<ConsumeResult>;
  /** Gives back what `consume` took, when the work it paid for failed. */
  release(uid: string, used: ConsumeResult, now: number): Promise<void>;
  updateAccount(uid: string, patch: Partial<Account>): Promise<void>;
  addPack(uid: string, pack: Pack): Promise<void>;

  createCheckout(c: Checkout): Promise<void>;
  getCheckout(id: string): Promise<Checkout | null>;
  setCheckoutStatus(id: string, status: Checkout["status"]): Promise<void>;
  /** Records a PayFast notification id. False if it was seen before (PayFast retries). */
  claimNotification(pfPaymentId: string, data: Record<string, string>): Promise<boolean>;

  addHistory(uid: string, e: Omit<HistoryEntry, "id">): Promise<void>;
  listHistory(uid: string, limit: number): Promise<HistoryEntry[]>;

  listStories(uid: string): Promise<Story[]>;
  saveStory(uid: string, s: Omit<Story, "id" | "at">, cap: number): Promise<Story>;
  deleteStory(uid: string, id: string): Promise<boolean>;

  createCheckin(c: Omit<Checkin, "id">): Promise<Checkin>;
  getCheckin(id: string): Promise<Checkin | null>;
  updateCheckin(id: string, patch: Partial<Checkin>): Promise<void>;
  deleteCheckin(id: string): Promise<void>;
  listCheckins(uid: string): Promise<Checkin[]>;
  dueCheckins(now: number): Promise<Checkin[]>;
  purgeableCheckins(now: number): Promise<Checkin[]>;

  /** Deletes history, stories and check-ins. Billing records and usage counters stay. */
  deleteUserData(uid: string): Promise<void>;
}

export const newId = () => randomBytes(12).toString("base64url");

export function toAccount(d: DocumentData | undefined): Account {
  if (!d) return { ...FREE_ACCOUNT, packs: [] };
  const plan: PlanId = d.plan in PLANS ? d.plan : "free";
  return {
    plan,
    status: d.status === "active" || d.status === "cancelled" ? d.status : "none",
    periodEnd: typeof d.periodEnd === "number" ? d.periodEnd : 0,
    source: d.source,
    payfastToken: typeof d.payfastToken === "string" ? d.payfastToken : undefined,
    packs: Array.isArray(d.packs) ? (d.packs as Pack[]) : [],
  };
}

/** Applies a pack decision: returns the packs with one unit taken from (or given back to) one pack. */
function adjustPack(packs: Pack[], packId: string, counter: Counter, by: number): Pack[] {
  return packs.map((p) => (p.id === packId ? { ...p, left: { ...p.left, [counter]: Math.max(0, (p.left[counter] ?? 0) + by) } } : p));
}

/* --------------------------------- Firestore -------------------------------- */

export class FirestoreStore implements Store {
  private db: Firestore;
  constructor() {
    this.db = getFirestore();
    try {
      // Optional fields (like pace when it couldn't be measured) are simply left out.
      this.db.settings({ ignoreUndefinedProperties: true });
    } catch {
      /* settings were already applied */
    }
  }
  private user(uid: string) {
    return this.db.collection("users").doc(uid);
  }
  private usage(uid: string, now: number) {
    return this.user(uid).collection("usage").doc(monthKey(now));
  }

  async getAccount(uid: string) {
    return toAccount((await this.user(uid).get()).data());
  }
  async getUsage(uid: string, now: number) {
    return ((await this.usage(uid, now).get()).data()?.counts ?? {}) as Partial<Counts>;
  }

  async consume(uid: string, counters: Counter[], now: number): Promise<ConsumeResult> {
    return this.db.runTransaction(async (tx) => {
      const userRef = this.user(uid);
      const usageRef = this.usage(uid, now);
      const [u, us] = await Promise.all([tx.get(userRef), tx.get(usageRef)]);
      let account = toAccount(u.data());
      const used = { ...((us.data()?.counts ?? {}) as Partial<Counts>) };
      const planInc: Partial<Record<Counter, number>> = {};
      const parts: UsedPart[] = [];
      let packChanged = false;
      for (const c of counters) {
        const d = decide(account, used, c, now);
        if (!d.ok) return d;
        if (d.from === "plan") {
          used[c] = (used[c] ?? 0) + 1;
          planInc[c] = (planInc[c] ?? 0) + 1;
          parts.push({ counter: c, from: "plan" });
        } else {
          account = { ...account, packs: adjustPack(account.packs, d.packId, c, -1) };
          packChanged = true;
          parts.push({ counter: c, from: "pack", packId: d.packId });
        }
      }
      if (Object.keys(planInc).length) {
        const counts = Object.fromEntries(Object.entries(planInc).map(([k, v]) => [k, FieldValue.increment(v as number)]));
        tx.set(usageRef, { counts, updatedAt: now }, { merge: true });
      }
      if (packChanged) tx.set(userRef, { packs: account.packs }, { merge: true });
      return { ok: true as const, parts, fromPack: parts.some((p) => p.from === "pack") };
    });
  }

  async release(uid: string, used: ConsumeResult, now: number) {
    if (!used.ok) return;
    try {
      const fromPlan = used.parts.filter((p) => p.from === "plan");
      const fromPack = used.parts.filter((p) => p.from === "pack");
      if (fromPlan.length) {
        const counts = Object.fromEntries(fromPlan.map((p) => [p.counter, FieldValue.increment(-1)]));
        await this.usage(uid, now).set({ counts }, { merge: true });
      }
      if (fromPack.length) {
        await this.db.runTransaction(async (tx) => {
          const ref = this.user(uid);
          const a = toAccount((await tx.get(ref)).data());
          let packs = a.packs;
          for (const p of fromPack) packs = adjustPack(packs, p.packId ?? "", p.counter, +1);
          tx.set(ref, { packs }, { merge: true });
        });
      }
    } catch (err) {
      console.warn("[store] release failed", (err as Error).message);
    }
  }

  async updateAccount(uid: string, patch: Partial<Account>) {
    await this.user(uid).set({ ...patch, updatedAt: Date.now() }, { merge: true });
  }

  async addPack(uid: string, pack: Pack) {
    await this.db.runTransaction(async (tx) => {
      const ref = this.user(uid);
      const a = toAccount((await tx.get(ref)).data());
      const packs = [...a.packs.filter((p) => p.expiresAt > Date.now()), pack].slice(-10);
      tx.set(ref, { packs, updatedAt: Date.now() }, { merge: true });
    });
  }

  async createCheckout(c: Checkout) {
    await this.db.collection("checkouts").doc(c.id).create(c);
  }
  async getCheckout(id: string) {
    const d = (await this.db.collection("checkouts").doc(id).get()).data();
    return d ? (d as Checkout) : null;
  }
  async setCheckoutStatus(id: string, status: Checkout["status"]) {
    await this.db.collection("checkouts").doc(id).set({ status, updatedAt: Date.now() }, { merge: true });
  }
  async claimNotification(pfPaymentId: string, data: Record<string, string>) {
    try {
      await this.db.collection("payfast_itn").doc(pfPaymentId).create({ ...data, receivedAt: Date.now() });
      return true;
    } catch (err) {
      if ((err as { code?: number }).code === 6) return false; // ALREADY_EXISTS
      throw err;
    }
  }

  async addHistory(uid: string, e: Omit<HistoryEntry, "id">) {
    await this.user(uid).collection("history").doc(newId()).set(e);
  }
  async listHistory(uid: string, limit: number) {
    const snap = await this.user(uid).collection("history").orderBy("at", "desc").limit(limit).get();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HistoryEntry, "id">) }));
  }

  async listStories(uid: string) {
    const snap = await this.user(uid).collection("stories").orderBy("at", "desc").limit(500).get();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Story, "id">) }));
  }
  async saveStory(uid: string, s: Omit<Story, "id" | "at">, cap: number) {
    const col = this.user(uid).collection("stories");
    const count = (await col.count().get()).data().count;
    if (count >= cap) throw new StoreLimitError(`Your answer bank is full (${cap} stories). Delete one first.`);
    const story: Story = { ...s, id: newId(), at: Date.now() };
    const { id, ...rest } = story;
    await col.doc(id).set(rest);
    return story;
  }
  async deleteStory(uid: string, id: string) {
    const ref = this.user(uid).collection("stories").doc(id);
    if (!(await ref.get()).exists) return false;
    await ref.delete();
    return true;
  }

  async createCheckin(c: Omit<Checkin, "id">) {
    const id = newId();
    await this.db.collection("checkins").doc(id).set(c);
    return { ...c, id };
  }
  async getCheckin(id: string) {
    const d = (await this.db.collection("checkins").doc(id).get()).data();
    return d ? ({ ...(d as Omit<Checkin, "id">), id } as Checkin) : null;
  }
  async updateCheckin(id: string, patch: Partial<Checkin>) {
    await this.db.collection("checkins").doc(id).set(patch, { merge: true });
  }
  async deleteCheckin(id: string) {
    await this.db.collection("checkins").doc(id).delete();
  }
  async listCheckins(uid: string) {
    const snap = await this.db.collection("checkins").where("uid", "==", uid).limit(20).get();
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Checkin, "id">), id: d.id }));
  }
  async dueCheckins(now: number) {
    const snap = await this.db.collection("checkins").where("alertAt", "<=", now).limit(50).get();
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Checkin, "id">), id: d.id })).filter((c) => c.status === "active");
  }
  async purgeableCheckins(now: number) {
    const snap = await this.db.collection("checkins").where("purgeAt", "<=", now).limit(50).get();
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Checkin, "id">), id: d.id }));
  }

  async deleteUserData(uid: string) {
    for (const sub of ["history", "stories"]) {
      const col = this.user(uid).collection(sub);
      for (;;) {
        const snap = await col.limit(200).get();
        if (snap.empty) break;
        const batch = this.db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    for (const c of await this.listCheckins(uid)) await this.deleteCheckin(c.id);
  }
}

export class StoreLimitError extends Error {}

/* ---------------------------------- memory ---------------------------------- */

/** Same rules, kept in process memory. Used by the offline checks and by DATA_STORE=memory for local trials. */
export class MemoryStore implements Store {
  accounts = new Map<string, Account>();
  usage = new Map<string, Partial<Counts>>();
  checkouts = new Map<string, Checkout>();
  notifications = new Set<string>();
  history = new Map<string, HistoryEntry[]>();
  stories = new Map<string, Story[]>();
  checkins = new Map<string, Checkin>();

  private key = (uid: string, now: number) => `${uid}:${monthKey(now)}`;
  async getAccount(uid: string) {
    const a = this.accounts.get(uid);
    return a ? { ...a, packs: a.packs.map((p) => ({ ...p, left: { ...p.left } })) } : { ...FREE_ACCOUNT, packs: [] };
  }
  async getUsage(uid: string, now: number) {
    return { ...(this.usage.get(this.key(uid, now)) ?? {}) };
  }
  async consume(uid: string, counters: Counter[], now: number): Promise<ConsumeResult> {
    let account = await this.getAccount(uid);
    const used = await this.getUsage(uid, now);
    const parts: UsedPart[] = [];
    for (const c of counters) {
      const d = decide(account, used, c, now);
      if (!d.ok) return d;
      if (d.from === "plan") {
        used[c] = (used[c] ?? 0) + 1;
        parts.push({ counter: c, from: "plan" });
      } else {
        account = { ...account, packs: adjustPack(account.packs, d.packId, c, -1) };
        parts.push({ counter: c, from: "pack", packId: d.packId });
      }
    }
    this.usage.set(this.key(uid, now), used);
    this.accounts.set(uid, account);
    return { ok: true, parts, fromPack: parts.some((p) => p.from === "pack") };
  }
  async release(uid: string, r: ConsumeResult, now: number) {
    if (!r.ok) return;
    const used = await this.getUsage(uid, now);
    const a = await this.getAccount(uid);
    let packs = a.packs;
    for (const p of r.parts) {
      if (p.from === "plan") used[p.counter] = Math.max(0, (used[p.counter] ?? 0) - 1);
      else packs = adjustPack(packs, p.packId ?? "", p.counter, +1);
    }
    this.usage.set(this.key(uid, now), used);
    this.accounts.set(uid, { ...a, packs });
  }
  async updateAccount(uid: string, patch: Partial<Account>) {
    this.accounts.set(uid, { ...(await this.getAccount(uid)), ...patch });
  }
  async addPack(uid: string, pack: Pack) {
    const a = await this.getAccount(uid);
    this.accounts.set(uid, { ...a, packs: [...a.packs.filter((p) => p.expiresAt > Date.now()), pack].slice(-10) });
  }
  async createCheckout(c: Checkout) {
    if (this.checkouts.has(c.id)) throw new Error("exists");
    this.checkouts.set(c.id, { ...c });
  }
  async getCheckout(id: string) {
    return this.checkouts.get(id) ?? null;
  }
  async setCheckoutStatus(id: string, status: Checkout["status"]) {
    const c = this.checkouts.get(id);
    if (c) c.status = status;
  }
  async claimNotification(id: string) {
    if (this.notifications.has(id)) return false;
    this.notifications.add(id);
    return true;
  }
  async addHistory(uid: string, e: Omit<HistoryEntry, "id">) {
    this.history.set(uid, [{ ...e, id: newId() }, ...(this.history.get(uid) ?? [])]);
  }
  async listHistory(uid: string, limit: number) {
    return (this.history.get(uid) ?? []).slice(0, limit);
  }
  async listStories(uid: string) {
    return [...(this.stories.get(uid) ?? [])];
  }
  async saveStory(uid: string, s: Omit<Story, "id" | "at">, cap: number) {
    const list = this.stories.get(uid) ?? [];
    if (list.length >= cap) throw new StoreLimitError(`Your answer bank is full (${cap} stories). Delete one first.`);
    const story = { ...s, id: newId(), at: Date.now() };
    this.stories.set(uid, [story, ...list]);
    return story;
  }
  async deleteStory(uid: string, id: string) {
    const list = this.stories.get(uid) ?? [];
    const next = list.filter((s) => s.id !== id);
    this.stories.set(uid, next);
    return next.length !== list.length;
  }
  async createCheckin(c: Omit<Checkin, "id">) {
    const ci = { ...c, id: newId() };
    this.checkins.set(ci.id, ci);
    return ci;
  }
  async getCheckin(id: string) {
    return this.checkins.get(id) ?? null;
  }
  async updateCheckin(id: string, patch: Partial<Checkin>) {
    const c = this.checkins.get(id);
    if (c) this.checkins.set(id, { ...c, ...patch });
  }
  async deleteCheckin(id: string) {
    this.checkins.delete(id);
  }
  async listCheckins(uid: string) {
    return [...this.checkins.values()].filter((c) => c.uid === uid);
  }
  async dueCheckins(now: number) {
    return [...this.checkins.values()].filter((c) => c.status === "active" && c.alertAt !== null && c.alertAt <= now);
  }
  async purgeableCheckins(now: number) {
    return [...this.checkins.values()].filter((c) => c.purgeAt !== null && c.purgeAt <= now);
  }
  async deleteUserData(uid: string) {
    this.history.delete(uid);
    this.stories.delete(uid);
    for (const c of await this.listCheckins(uid)) this.checkins.delete(c.id);
  }
}

let current: Store | null = null;
/** The store in use. Firestore unless DATA_STORE=memory (local trials only: data is lost on restart). */
export function store(): Store {
  if (!current) {
    if (process.env.DATA_STORE === "memory") {
      console.warn("[store] DATA_STORE=memory: plans and usage are kept in memory and lost on restart. Use Firestore in production.");
      current = new MemoryStore();
    } else current = new FirestoreStore();
  }
  return current;
}
export function useStore(s: Store) {
  current = s;
}
