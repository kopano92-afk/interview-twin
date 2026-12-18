import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { Counter, Feature, PlanId } from "../types";

export interface PublicPlan {
  id: PlanId;
  name: string;
  priceZar: number;
  tagline: string;
  highlights: string[];
  limits: Record<Counter, number>;
  interviewMinutes: number;
  features: Feature[];
}

export interface PlansResponse {
  plans: PublicPlan[];
  pack: { id: "interview_pack"; name: string; priceZar: number; days: number; highlights: string[]; credits: Partial<Record<Counter, number>> };
  paymentsEnabled: boolean;
}

export interface Me {
  plan: PlanId;
  planName: string;
  status: "active" | "cancelled" | "none";
  periodEnd: number | null;
  source: "payfast" | "admin" | null;
  interviewMinutes: number;
  limits: Record<Counter, number>;
  used: Partial<Record<Counter, number>>;
  remaining: Record<Counter, number>;
  features: Feature[];
  packs: { id: string; expiresAt: number; left: Partial<Record<Counter, number>> }[];
  paymentsEnabled: boolean;
}

/*
 * Whether payments are switched on (PAYMENTS_ENABLED on the server). Off until the server says
 * otherwise, so the pricing page and every "See plans" link stay hidden while payments are off,
 * with no flash of them on load. The server is the only switch: it also refuses the billing routes.
 */
let paymentsOn = false;
let paymentsAsked: Promise<void> | null = null;
const paymentListeners = new Set<() => void>();

function setPaymentsOn(on: boolean) {
  if (on === paymentsOn) return;
  paymentsOn = on;
  paymentListeners.forEach((l) => l());
}

export function usePaymentsOn(): boolean {
  const [on, setOn] = useState(paymentsOn);
  useEffect(() => {
    const listener = () => setOn(paymentsOn);
    paymentListeners.add(listener);
    listener();
    paymentsAsked ??= api<PlansResponse>("/plans")
      .then((r) => setPaymentsOn(r.paymentsEnabled === true))
      .catch(() => {
        paymentsAsked = null;
      });
    return () => {
      paymentListeners.delete(listener);
    };
  }, []);
  return on;
}

/** The signed-in user's plan and what is left this month, straight from the server. */
export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const next = await api<Me>("/me");
      setPaymentsOn(next.paymentsEnabled === true);
      setMe(next);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const on = () => void refresh();
    window.addEventListener("interview-twin:plan-changed", on);
    return () => window.removeEventListener("interview-twin:plan-changed", on);
  }, [refresh]);
  return { me, error, refresh };
}

export const planChanged = () => window.dispatchEvent(new Event("interview-twin:plan-changed"));

export const has = (me: Me | null, f: Feature) => !!me?.features.includes(f);

/**
 * Starts a PayFast checkout: the server builds and signs the form, the browser posts it to PayFast.
 * Card details are typed on PayFast's own page and never reach Interview Twin.
 */
export async function startCheckout(product: PlanId | "interview_pack") {
  const { action, fields } = await api<{ action: string; fields: [string, string][] }>("/billing/checkout", { body: { product } });
  const url = new URL(action);
  if (url.protocol !== "https:" || !/^(www|sandbox)\.payfast\.co\.za$/.test(url.hostname)) throw new Error("Unexpected payment address.");
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url.toString();
  for (const [name, value] of fields) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export const rand = (n: number) => `R${n.toLocaleString("en-ZA")}`;
export const sastDate = (ms: number) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric" }).format(ms);
