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
  FIREBASE_PROJECT_ID: required("FIREBASE_PROJECT_ID", "Firebase console > Project settings > General > Project ID.", 3),
  FIREBASE_CLIENT_EMAIL: required(
    "FIREBASE_CLIENT_EMAIL",
    "Firebase console > Project settings > Service accounts > Generate new private key; copy client_email from the JSON.",
    6,
  ),
  FIREBASE_PRIVATE_KEY: required(
    "FIREBASE_PRIVATE_KEY",
    "Copy private_key from the same service account JSON, in double quotes, keeping the \\n parts.",
    100,
  ),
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
});

const parsed = schema.safeParse(process.env);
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
  FIREBASE_PRIVATE_KEY: parsed.data.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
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
