import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";

// Prebuilt voice names are single words such as Kore, Puck or Charon. Empty means "use the default".
const voiceName = (fallback: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().regex(/^[A-Za-z]{2,30}$/, "must be a Gemini prebuilt voice name, e.g. Kore").default(fallback),
  );

// The single .env file lives at the repo root, shared with the client (Vite only exposes VITE_* vars).
const here = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(here, "../../.env"), quiet: true });

/** A required string with a message that says where to get the value. */
const required = (name: string, where: string, min = 1) =>
  z.string({ error: `${name} is missing. ${where}` }).trim().min(min, `${name} looks wrong. ${where}`);

const schema = z.object({
  GEMINI_API_KEY: required("GEMINI_API_KEY", "Create one at https://aistudio.google.com/apikey.", 20),
  GEMINI_LIVE_MODEL: required("GEMINI_LIVE_MODEL", "Use a Live API model name, e.g. gemini-3.1-flash-live-preview.", 6),
  GEMINI_TEXT_MODEL: required("GEMINI_TEXT_MODEL", "Use a text model name, e.g. gemini-3.5-flash.", 6),
  GEMINI_TTS_MODEL: required("GEMINI_TTS_MODEL", "Use a TTS model name, e.g. gemini-2.5-flash-preview-tts.", 6),
  GEMINI_LIVE_API_VERSION: z.string().default("v1alpha"),
  GEMINI_SEARCH_ENABLED: z
    .string()
    .default("true")
    .transform((v) => v.trim().toLowerCase() === "true"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ALLOWED_ORIGIN: z.string().default("http://localhost:5173"),
  MAX_SESSION_MINUTES: z.coerce.number().int().min(2).max(60).default(15),
  ORG_ADMIN_PASSCODE: required("ORG_ADMIN_PASSCODE", "Make up a passcode of at least 8 characters for the For companies page.", 8),
  // On Firebase App Hosting (Cloud Run) these three can be left empty: the server then signs in to
  // Firebase with the backend's own service account (Application Default Credentials) and reads the
  // project ID from FIREBASE_CONFIG, which App Hosting sets. Elsewhere, set all three from a
  // service account key: Firebase console > Project settings > Service accounts > Generate new private key.
  FIREBASE_PROJECT_ID: z.string().trim().default(""),
  FIREBASE_CLIENT_EMAIL: z.string().trim().default(""),
  FIREBASE_PRIVATE_KEY: z.string().default(""),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  // Gemini TTS prebuilt voice names for turn-based mode (one per panelist).
  TTS_VOICE_THANDI: voiceName("Kore"),
  TTS_VOICE_SIPHO: voiceName("Puck"),
  TTS_VOICE_CEO: voiceName("Charon"),
  // The one voice used for the whole Live session (Live sets the voice once per session).
  LIVE_VOICE: voiceName("Charon"),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().optional(),
  OPENROUTER_DAILY_LIMIT: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).max(10000).default(45)),
  BACKUP_AI_BASE_URL: z.string().url("BACKUP_AI_BASE_URL must be a URL like https://api.groq.com/openai/v1").optional().or(z.literal("")),
  BACKUP_AI_API_KEY: z.string().optional(),
  BACKUP_AI_MODEL: z.string().optional(),
  BACKUP_AI_TRANSCRIBE_MODEL: z.string().optional(),
  TRUST_PROXY: z
    .string()
    .default("false")
    .transform((v) => v.trim().toLowerCase() === "true"),
  // Where plans and usage live. "firestore" (default) uses the Firebase service account above.
  // "memory" keeps everything in this process only: for local tests, never for real users.
  DATA_STORE: z.enum(["firestore", "memory"]).default("firestore"),
  // Gemini Live: frames per second of camera video sent to the model. 0 (default) sends none,
  // which keeps Live cost to audio only. The report still looks at up to 12 sampled frames.
  LIVE_VIDEO_FPS: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(1).default(0)),
  // Master switch for payments. Off by default: the pricing page, checkout, cancel and the
  // PayFast notification route are all switched off and everyone uses the app on the free plan.
  // Set PAYMENTS_ENABLED=true (with the PayFast keys below) to sell plans again.
  PAYMENTS_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v.trim().toLowerCase() === "true"),
  // PayFast (South Africa). Only used when PAYMENTS_ENABLED=true.
  PAYFAST_MERCHANT_ID: z.string().trim().regex(/^\d*$/, "PAYFAST_MERCHANT_ID is the number on your PayFast dashboard.").default(""),
  PAYFAST_MERCHANT_KEY: z.string().trim().default(""),
  PAYFAST_PASSPHRASE: z.string().trim().default(""),
  PAYFAST_SANDBOX: z
    .string()
    .default("true")
    .transform((v) => v.trim().toLowerCase() !== "false"),
  PAYFAST_VERIFY_SOURCE_IP: z
    .string()
    .default("true")
    .transform((v) => v.trim().toLowerCase() !== "false"),
  // Public addresses PayFast sends people back to and posts notifications to. Must be https in production.
  PUBLIC_APP_URL: z.string().url("PUBLIC_APP_URL must be a URL like https://interviewtwin.co.za").optional().or(z.literal("")).default(""),
  PUBLIC_API_URL: z.string().url("PUBLIC_API_URL must be a URL like https://api.interviewtwin.co.za").optional().or(z.literal("")).default(""),
  // Safety check-in alerts by email (Resend). Without these the app offers a WhatsApp message instead.
  RESEND_API_KEY: z.string().trim().default(""),
  ALERT_FROM_EMAIL: z.string().trim().default(""),
});

/** The project ID App Hosting and Cloud Run hand to the server, used when FIREBASE_PROJECT_ID is empty. */
function platformProjectId(): string {
  try {
    const cfg = JSON.parse(process.env.FIREBASE_CONFIG ?? "{}") as { projectId?: unknown };
    if (typeof cfg.projectId === "string" && cfg.projectId.trim()) return cfg.projectId.trim();
  } catch {
    // FIREBASE_CONFIG can also be a file path; fall through to the Cloud variables.
  }
  return (process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT ?? "").trim();
}

const parsed = schema
  .superRefine((v, ctx) => {
    const projectId = v.FIREBASE_PROJECT_ID || platformProjectId();
    if (!/^[a-z0-9-]{3,63}$/.test(projectId)) {
      ctx.addIssue({
        code: "custom",
        path: ["FIREBASE_PROJECT_ID"],
        message: "FIREBASE_PROJECT_ID is missing or looks wrong. Firebase console > Project settings > General > Project ID.",
      });
    }
    // A key needs both halves; half a key is a typo, not a choice.
    if (Boolean(v.FIREBASE_CLIENT_EMAIL) !== Boolean(v.FIREBASE_PRIVATE_KEY.trim())) {
      ctx.addIssue({
        code: "custom",
        path: [v.FIREBASE_CLIENT_EMAIL ? "FIREBASE_PRIVATE_KEY" : "FIREBASE_CLIENT_EMAIL"],
        message: "Set both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY from the same service account JSON, or leave both empty on Firebase App Hosting.",
      });
    }
    if (v.FIREBASE_PRIVATE_KEY.trim() && v.FIREBASE_PRIVATE_KEY.trim().length < 100) {
      ctx.addIssue({ code: "custom", path: ["FIREBASE_PRIVATE_KEY"], message: "FIREBASE_PRIVATE_KEY looks cut short. Copy private_key from the service account JSON." });
    }
  })
  .safeParse(process.env);
if (!parsed.success) {
  console.error("\n[interview-twin] Your .env is not complete:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  console.error("Copy .env.example to .env at the repo root and fill it in. See README.md.\n");
  process.exit(1);
}

export const env = {
  ...parsed.data,
  // Service account keys pasted into .env usually carry literal "\n" sequences.
  FIREBASE_PROJECT_ID: parsed.data.FIREBASE_PROJECT_ID || platformProjectId(),
  FIREBASE_PRIVATE_KEY: parsed.data.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  PUBLIC_APP_URL: parsed.data.PUBLIC_APP_URL ?? "",
  PUBLIC_API_URL: parsed.data.PUBLIC_API_URL ?? "",
  ALLOWED_ORIGINS: parsed.data.ALLOWED_ORIGIN.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

export const LIMITS = {
  JOB_AD_CHARS: 20_000,
  CV_CHARS: 20_000,
  ROLE_TITLE_CHARS: 120,
  ROLE_COMPANY_CHARS: 120,
  ROLE_DESCRIPTION_CHARS: 20_000,
  ROLE_QUESTION_CHARS: 500,
  ROLE_MAX_QUESTIONS: 25,
  MAX_ROLES: 200,
  TRANSCRIPT_TURNS: 200,
  TRANSCRIPT_TURN_CHARS: 4_000,
  REPORT_FRAMES: 12,
  FRAME_BASE64_CHARS: 300_000, // ~225 KB JPEG
  ANSWER_AUDIO_BASE64_CHARS: 6_000_000, // ~4.5 MB WAV, about 2 minutes of 16 kHz mono
} as const;
