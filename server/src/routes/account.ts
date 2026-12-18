import { Router, json } from "express";
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import { requireAuth, userOf } from "../auth.js";
import { billingEnabled, cancelSubscription, createCheckout } from "../billing.js";
import { limits } from "../limits.js";
import { PlanError, upsell } from "../entitlements.js";
import { env } from "../env.js";
import { PAID_PLANS, PRODUCTS, effectivePlan, featuresOf, livePacks, publicPlans, remaining, type PlanId } from "../plans.js";
import { store } from "../store.js";
import { requireAdmin } from "./roles.js";

export const accountRouter = Router();
const smallJson = json({ limit: "10kb" });
const DAY = 24 * 60 * 60_000;

/** Public: the pricing page can show plans before sign-in. */
accountRouter.get("/plans", (_req, res) => {
  res.json({ ...publicPlans(), paymentsEnabled: billingEnabled() });
});

accountRouter.get("/me", requireAuth, limits.account, async (req, res) => {
  const { uid } = userOf(req);
  const now = Date.now();
  const [account, used] = await Promise.all([store().getAccount(uid), store().getUsage(uid, now)]);
  const plan = effectivePlan(account, now);
  res.json({
    plan: plan.id,
    planName: plan.name,
    status: plan.id === "free" ? "none" : account.status,
    periodEnd: plan.id === "free" ? null : account.periodEnd,
    source: account.source ?? null,
    interviewMinutes: plan.interviewMinutes,
    limits: plan.limits,
    used,
    remaining: remaining(account, used, now),
    features: [...featuresOf(account, now)],
    packs: livePacks(account, now).map((p) => ({ id: p.id, expiresAt: p.expiresAt, left: p.left })),
    paymentsEnabled: billingEnabled(),
  });
});

/** Deletes everything we keep about practice: history, answer bank and check-ins. */
accountRouter.delete("/me/data", requireAuth, limits.account, async (req, res) => {
  await store().deleteUserData(userOf(req).uid);
  res.status(204).end();
});

accountRouter.get("/progress", requireAuth, limits.account, async (req, res) => {
  const { uid } = userOf(req);
  const account = await store().getAccount(uid);
  if (!featuresOf(account, Date.now()).has("progress")) {
    throw new PlanError(`The progress tracker isn't part of the Free plan.${upsell("Upgrade to use it.")}`, "progress");
  }
  res.json({ history: await store().listHistory(uid, 50) });
});

/* ---------------------------------- billing --------------------------------- */

/** While PAYMENTS_ENABLED is off, the billing routes don't exist as far as callers can tell. */
accountRouter.use("/billing", (_req, res, next) => {
  if (env.PAYMENTS_ENABLED) return next();
  res.status(404).json({ error: "Not found." });
});

const checkoutBody = z.object({ product: z.enum(PRODUCTS as [string, ...string[]]) });

accountRouter.post("/billing/checkout", requireAuth, limits.billing, smallJson, async (req, res) => {
  if (!billingEnabled()) {
    res.status(503).json({ error: "Payments aren't switched on yet. Ask the app owner to add the PayFast keys." });
    return;
  }
  const { product } = checkoutBody.parse(req.body);
  const user = userOf(req);
  const account = await store().getAccount(user.uid);
  const now = Date.now();
  const current = effectivePlan(account, now).id;
  if (product === current && account.status === "active") {
    res.status(409).json({ error: `You're already on the ${effectivePlan(account, now).name} plan.` });
    return;
  }
  const form = await createCheckout(user, product as (typeof PRODUCTS)[number]);
  res.json(form);
});

/** Stops renewals. The plan stays until the end of the month already paid for. */
accountRouter.post("/billing/cancel", requireAuth, limits.billing, async (req, res) => {
  const { uid } = userOf(req);
  const account = await store().getAccount(uid);
  if (account.status !== "active" || account.plan === "free") {
    res.status(409).json({ error: "There's no active subscription to cancel." });
    return;
  }
  if (account.source === "payfast" && account.payfastToken) {
    if (!billingEnabled()) {
      res.status(503).json({ error: "Payments aren't switched on, so the subscription can't be reached right now." });
      return;
    }
    await cancelSubscription(account.payfastToken);
  }
  await store().updateAccount(uid, { status: "cancelled" });
  res.json({ ok: true, periodEnd: account.periodEnd });
});

/* --------------------------- admin: set a plan for testing --------------------------- */

const adminPlanBody = z
  .object({
    email: z.string().trim().email().max(200).optional(),
    uid: z.string().trim().regex(/^[A-Za-z0-9_-]{6,128}$/).optional(),
    plan: z.enum(["free", ...PAID_PLANS]),
    days: z.number().int().min(1).max(366).default(30),
  })
  .refine((b) => b.email || b.uid, { message: "Give an email or a uid." });

accountRouter.post("/admin/plan", requireAuth, limits.admin, requireAdmin, smallJson, async (req, res) => {
  const body = adminPlanBody.parse(req.body);
  let uid = body.uid;
  if (!uid && body.email) {
    try {
      uid = (await getAuth().getUserByEmail(body.email)).uid;
    } catch {
      res.status(404).json({ error: "No user has signed in with that email yet." });
      return;
    }
  }
  if (!uid) return;
  const plan = body.plan as PlanId;
  await store().updateAccount(
    uid,
    plan === "free"
      ? { plan: "free", status: "none", periodEnd: 0, source: "admin" }
      : { plan, status: "cancelled", periodEnd: Date.now() + body.days * DAY, source: "admin" },
  );
  console.log(`[admin] ${userOf(req).uid} set ${uid} to ${plan} for ${body.days} days`);
  res.json({ ok: true, uid, plan, periodEnd: plan === "free" ? null : Date.now() + body.days * DAY });
});
