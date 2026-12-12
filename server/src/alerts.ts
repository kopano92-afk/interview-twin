import { env } from "./env.js";
import { store, type Checkin } from "./store.js";

/**
 * Safety check-ins. Before an interview the user names a trusted contact and when they expect to be
 * out. If they haven't tapped "I'm safe" 30 minutes after that, the contact gets an email.
 * The check-in is deleted when they tap "I'm safe", and 24 hours after an alert.
 */

export const GRACE_MS = 30 * 60_000;
const PURGE_AFTER_ALERT_MS = 24 * 60 * 60_000;

export const emailEnabled = () => Boolean(env.RESEND_API_KEY && env.ALERT_FROM_EMAIL);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const sast = (ms: number) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(ms);

export function alertText(c: Checkin) {
  const subject = `${c.userName} hasn't checked in after their job interview`;
  const lines = [
    `Hi ${c.contactName},`,
    "",
    `${c.userName} asked Interview Twin to tell you if they didn't check in after a job interview. They haven't checked in yet.`,
    "",
    `Where: ${c.place}`,
    `Interview started: ${sast(c.startsAt)}`,
    `They expected to be out by: ${sast(c.expectedOutAt)}`,
    "",
    `Please try to reach ${c.userName} by phone. If you can't reach them and you're worried, call SAPS on 10111 or 112 from a cellphone.`,
    "",
    "This is an automatic message. Interview Twin deletes this check-in 24 hours after sending it.",
  ];
  return { subject, text: lines.join("\n") };
}

async function sendEmail(to: string, subject: string, text: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.ALERT_FROM_EMAIL, to: [to], subject, text, html: `<pre style="font-family:inherit;white-space:pre-wrap">${esc(text)}</pre>` }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** One pass: alert overdue check-ins, then delete old ones. Exported for the offline checks. */
export async function sweepCheckins(now = Date.now(), send: (to: string, subject: string, text: string) => Promise<void> = sendEmail) {
  const s = store();
  let alerted = 0;
  for (const c of await s.dueCheckins(now)) {
    // Mark first so a crash mid-send never sends twice.
    await s.updateCheckin(c.id, { status: "alerted", alertAt: null, purgeAt: now + PURGE_AFTER_ALERT_MS });
    if (emailEnabled() || send !== sendEmail) {
      const { subject, text } = alertText(c);
      try {
        await send(c.contactEmail, subject, text);
        alerted++;
      } catch (err) {
        console.error("[checkin] alert email failed", c.id, (err as Error).message);
      }
    }
  }
  for (const c of await s.purgeableCheckins(now)) await s.deleteCheckin(c.id);
  return alerted;
}

let timer: NodeJS.Timeout | null = null;
export function startCheckinSweeper() {
  if (timer) return;
  if (!emailEnabled()) console.log("[checkin] RESEND_API_KEY or ALERT_FROM_EMAIL not set: check-ins will offer a WhatsApp message instead of email alerts.");
  timer = setInterval(() => {
    sweepCheckins().catch((err) => console.error("[checkin] sweep failed", (err as Error).message));
  }, 60_000);
  timer.unref();
}
