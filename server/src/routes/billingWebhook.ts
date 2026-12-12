import { Router, text } from "express";
import {
  amountMatches,
  applyNotification,
  billingEnabled,
  confirmWithPayfast,
  itnParamString,
  itnSignatureValid,
  merchantMatches,
  sourceIsPayfast,
} from "../billing.js";
import { env } from "../env.js";
import { store } from "../store.js";

/**
 * PayFast's ITN (instant transaction notification). PayFast posts form data here after a payment,
 * on every monthly renewal and when a subscription is cancelled. No sign-in: trust comes only from
 * the four checks below. Mounted before the JSON parsers so the raw body keeps its field order.
 */
export const billingWebhookRouter = Router();

billingWebhookRouter.post(
  "/billing/payfast/itn",
  text({ type: "application/x-www-form-urlencoded", limit: "20kb" }),
  async (req, res) => {
    // PayFast only needs a 200. Anything we reject is logged and answered the same way, so the
    // response tells an attacker nothing.
    const done = () => res.status(200).end();
    if (!billingEnabled() || typeof req.body !== "string") return done();

    const pairs = [...new URLSearchParams(req.body).entries()] as [string, string][];
    const data = Object.fromEntries(pairs);
    const tag = `[payfast] ${String(data.m_payment_id ?? "?").slice(0, 40)} ${String(data.payment_status ?? "?").slice(0, 20)}`;

    try {
      if (!itnSignatureValid(pairs, env.PAYFAST_PASSPHRASE)) return void (console.warn(tag, "rejected: bad signature"), done());
      if (!merchantMatches(data)) return void (console.warn(tag, "rejected: wrong merchant"), done());
      if (!(await sourceIsPayfast(req.ip))) return void (console.warn(tag, "rejected: not from a PayFast server", req.ip), done());

      const checkout = await store().getCheckout(String(data.m_payment_id ?? ""));
      if (!checkout) return void (console.warn(tag, "rejected: unknown checkout"), done());
      if (!amountMatches(data, checkout.amount)) return void (console.warn(tag, "rejected: amount doesn't match"), done());
      if (data.custom_str1 && data.custom_str1 !== checkout.product) return void (console.warn(tag, "rejected: product doesn't match"), done());

      if (!(await confirmWithPayfast(itnParamString(pairs)))) return void (console.warn(tag, "rejected: PayFast did not confirm"), done());

      const outcome = await applyNotification(data);
      console.log(tag, outcome);
      done();
    } catch (err) {
      // A 500 makes PayFast retry later, which is what we want if Firestore had a hiccup.
      console.error(tag, "failed", (err as Error).message);
      res.status(500).end();
    }
  },
);
