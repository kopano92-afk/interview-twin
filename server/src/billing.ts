import { createHash, timingSafeEqual } from "node:crypto";
import { promises as dns } from "node:dns";
import { env } from "./env.js";
import { PACK, PLANS, productName, productPrice, type PaidPlanId, type ProductId } from "./plans.js";
import { newId, store } from "./store.js";

/**
 * PayFast (Payfast by Network) integration: a signed redirect form for checkout, an ITN
 * (instant transaction notification) handler that sets the plan on the server, and the
 * subscriptions API for cancelling. Keys come from env and never reach the browser.
 *
 * Checks on every notification, as PayFast's developer docs require:
 *   1. the signature matches (MD5 with the passphrase),
 *   2. it came from a PayFast server (source IP is one of PayFast's hosts),
 *   3. the amount matches the checkout we created,
 *   4. PayFast confirms the data with a server-to-server call to /eng/query/validate.
 */

export const billingEnabled = () => Boolean(env.PAYMENTS_ENABLED && env.PAYFAST_MERCHANT_ID && env.PAYFAST_MERCHANT_KEY && env.PAYFAST_PASSPHRASE && env.PUBLIC_API_URL && env.PUBLIC_APP_URL);

const host = () => (env.PAYFAST_SANDBOX ? "sandbox.payfast.co.za" : "www.payfast.co.za");
export const processUrl = () => `https://${host()}/eng/process`;
const validateUrl = () => `https://${host()}/eng/query/validate`;
const VALID_HOSTS = ["www.payfast.co.za", "sandbox.payfast.co.za", "w1w.payfast.co.za", "w2w.payfast.co.za"];

/** PHP's urlencode(): spaces as "+", everything but letters, digits and -_. percent-encoded in upper case. */
export function phpUrlencode(v: string): string {
  return encodeURIComponent(v)
    .replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, "+");
}

const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

/** Signature for the checkout form: fields in the documented order, empty ones left out, passphrase last. */
export function formSignature(fields: [string, string][], passphrase: string): string {
  const parts = fields.filter(([, v]) => v !== "").map(([k, v]) => `${k}=${phpUrlencode(v.trim())}`);
  if (passphrase) parts.push(`passphrase=${phpUrlencode(passphrase.trim())}`);
  return md5(parts.join("&"));
}

/** The parameter string PayFast signed: every field except `signature`, in the order received. */
export function itnParamString(pairs: [string, string][]): string {
  return pairs
    .filter(([k]) => k !== "signature")
    .map(([k, v]) => `${k}=${phpUrlencode(v)}`)
    .join("&");
}

export function itnSignatureValid(pairs: [string, string][], passphrase: string): boolean {
  const given = pairs.find(([k]) => k === "signature")?.[1] ?? "";
  if (!/^[a-f0-9]{32}$/.test(given)) return false;
  const base = itnParamString(pairs);
  const expected = md5(passphrase ? `${base}&passphrase=${phpUrlencode(passphrase.trim())}` : base);
  return timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}

let hostIps: { at: number; ips: Set<string> } | null = null;
/** Resolves PayFast's notification hosts (cached for 10 minutes). */
async function payfastIps(): Promise<Set<string>> {
  if (hostIps && Date.now() - hostIps.at < 10 * 60_000) return hostIps.ips;
  const ips = new Set<string>();
  await Promise.all(
    VALID_HOSTS.map(async (h) => {
      try {
        for (const ip of await dns.resolve4(h)) ips.add(ip);
      } catch {
        /* a host that doesn't resolve just adds nothing */
      }
    }),
  );
  hostIps = { at: Date.now(), ips };
  return ips;
}

export async function sourceIsPayfast(ip: string | undefined): Promise<boolean> {
  if (!env.PAYFAST_VERIFY_SOURCE_IP) return true;
  if (!ip) return false;
  const v4 = ip.replace(/^::ffff:/, "");
  return (await payfastIps()).has(v4);
}

/** Server-to-server confirmation: PayFast answers "VALID" only for data it really sent. */
export async function confirmWithPayfast(paramString: string): Promise<boolean> {
  const res = await fetch(validateUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: paramString,
    signal: AbortSignal.timeout(15_000),
  });
  const text = (await res.text()).trim();
  return res.ok && text === "VALID";
}

const amountString = (zar: number) => zar.toFixed(2);

/** Builds the signed form the browser posts to PayFast. Records a pending checkout first. */
export async function createCheckout(user: { uid: string; email?: string; name?: string }, product: ProductId) {
  const id = newId();
  const amount = amountString(productPrice(product));
  await store().createCheckout({ id, uid: user.uid, product, amount, createdAt: Date.now(), status: "pending" });
  const app = env.PUBLIC_APP_URL.replace(/\/+$/, "");
  const api = env.PUBLIC_API_URL.replace(/\/+$/, "");
  const first = (user.name ?? "").split(/\s+/)[0]?.slice(0, 100) ?? "";
  const isSub = product !== "interview_pack";
  // Order matters: this is the order in PayFast's documentation, which the signature follows.
  const fields: [string, string][] = [
    ["merchant_id", env.PAYFAST_MERCHANT_ID],
    ["merchant_key", env.PAYFAST_MERCHANT_KEY],
    ["return_url", `${app}/#/billing/return`],
    ["cancel_url", `${app}/#/pricing?cancelled=1`],
    ["notify_url", `${api}/api/billing/payfast/itn`],
    ["name_first", first],
    ["email_address", user.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) ? user.email.slice(0, 100) : ""],
    ["m_payment_id", id],
    ["amount", amount],
    ["item_name", productName(product)],
    ["item_description", isSub ? `${PLANS[product as PaidPlanId].name} plan, billed monthly. Cancel any time.` : `${PACK.name}, once-off, valid ${PACK.days} days.`],
    ["custom_str1", product],
  ];
  if (isSub) {
    fields.push(["subscription_type", "1"], ["recurring_amount", amount], ["frequency", "3"], ["cycles", "0"]);
  }
  const signature = formSignature(fields, env.PAYFAST_PASSPHRASE);
  return { action: processUrl(), fields: [...fields.filter(([, v]) => v !== ""), ["signature", signature] as [string, string]] };
}

/** Signature for PayFast's REST API: all headers, body fields and the passphrase, sorted by key. */
export function apiSignature(values: Record<string, string>): string {
  return md5(
    Object.keys(values)
      .sort()
      .filter((k) => values[k] !== "")
      .map((k) => `${k}=${phpUrlencode(values[k] ?? "")}`)
      .join("&"),
  );
}

/** Cancels a PayFast subscription. The plan stays until the end of the paid period. */
export async function cancelSubscription(token: string): Promise<void> {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(token)) throw new Error("Bad subscription token.");
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00");
  const headers = { "merchant-id": env.PAYFAST_MERCHANT_ID, version: "v1", timestamp };
  const signature = apiSignature({ ...headers, passphrase: env.PAYFAST_PASSPHRASE });
  const url = `https://api.payfast.co.za/subscriptions/${encodeURIComponent(token)}/cancel${env.PAYFAST_SANDBOX ? "?testing=true" : ""}`;
  const res = await fetch(url, { method: "PUT", headers: { ...headers, signature }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    throw new Error(`PayFast could not cancel the subscription (${res.status}): ${body}`);
  }
}

/* ----------------------------- notification logic ---------------------------- */

const DAY = 24 * 60 * 60_000;
/** One month of access plus 3 days of grace, so a renewal that arrives a little late never locks anyone out. */
export const PERIOD_MS = 31 * DAY + 3 * DAY;

export type ItnOutcome = "plan_set" | "plan_cancelled" | "pack_added" | "ignored" | "duplicate";

/**
 * Applies a notification that has already passed every security check.
 * Idempotent: the same pf_payment_id is only ever applied once.
 */
export async function applyNotification(data: Record<string, string>, now = Date.now()): Promise<ItnOutcome> {
  const checkoutId = data.m_payment_id ?? "";
  const checkout = await store().getCheckout(checkoutId);
  if (!checkout) return "ignored";
  const status = (data.payment_status ?? "").toUpperCase();
  const pfId = data.pf_payment_id || `${checkoutId}:${status}:${data.token ?? ""}`;
  if (!(await store().claimNotification(pfId, { m_payment_id: checkoutId, payment_status: status, uid: checkout.uid }))) return "duplicate";

  const product = checkout.product as ProductId;
  const account = await store().getAccount(checkout.uid);

  if (status === "COMPLETE") {
    await store().setCheckoutStatus(checkoutId, "paid");
    if (product === "interview_pack") {
      await store().addPack(checkout.uid, { id: checkoutId, expiresAt: now + PACK.days * DAY, left: { ...PACK.credits } });
      return "pack_added";
    }
    const token = data.token ?? "";
    // Upgrading or switching: stop the old subscription so the user is never billed twice.
    if (account.payfastToken && token && account.payfastToken !== token && account.status === "active") {
      await cancelSubscription(account.payfastToken).catch((err) => console.error("[billing] couldn't cancel old subscription", (err as Error).message));
    }
    await store().updateAccount(checkout.uid, {
      plan: product,
      status: "active",
      periodEnd: now + PERIOD_MS,
      source: "payfast",
      ...(token ? { payfastToken: token } : {}),
    });
    return "plan_set";
  }
  if (status === "CANCELLED") {
    if (account.payfastToken && data.token === account.payfastToken) {
      await store().updateAccount(checkout.uid, { status: "cancelled" });
      return "plan_cancelled";
    }
    return "ignored";
  }
  if (status === "FAILED") await store().setCheckoutStatus(checkoutId, "failed");
  return "ignored";
}

export function amountMatches(data: Record<string, string>, expected: string) {
  const got = Number.parseFloat(data.amount_gross ?? "");
  return Number.isFinite(got) && Math.abs(got - Number.parseFloat(expected)) <= 0.01;
}

export function merchantMatches(data: Record<string, string>) {
  return (data.merchant_id ?? "") === env.PAYFAST_MERCHANT_ID;
}
