import { ApiError } from "@google/genai";
import type { z } from "zod";
import { env } from "./env.js";

/**
 * Backup AI providers, used only when Gemini is out of quota or unavailable.
 * Any OpenAI-compatible endpoint works (for example Groq or OpenRouter free models).
 * Keys stay on the server.
 */
export interface BackupProvider {
  name: string;
  baseUrl: string;
  apiKey: string;
  /** One model, or several for OpenRouter, which tries them in order. */
  models: string[];
  transcribeModel?: string;
  extraHeaders?: Record<string, string>;
  /** Calls allowed per UTC day, so a free tier is not used up by one demo. */
  dailyLimit: number;
}

const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

const configured: (BackupProvider | null)[] = [
  env.OPENROUTER_API_KEY && list(env.OPENROUTER_MODEL).length
    ? {
        name: "OpenRouter",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: env.OPENROUTER_API_KEY,
        models: list(env.OPENROUTER_MODEL).slice(0, 3),
        extraHeaders: { "X-Title": "Interview Twin" },
        dailyLimit: env.OPENROUTER_DAILY_LIMIT,
      }
    : null,
  env.BACKUP_AI_BASE_URL && env.BACKUP_AI_API_KEY && env.BACKUP_AI_MODEL
    ? {
        name: "second backup",
        baseUrl: env.BACKUP_AI_BASE_URL,
        apiKey: env.BACKUP_AI_API_KEY,
        models: [env.BACKUP_AI_MODEL],
        ...(env.BACKUP_AI_TRANSCRIBE_MODEL ? { transcribeModel: env.BACKUP_AI_TRANSCRIBE_MODEL } : {}),
        dailyLimit: 1000,
      }
    : null,
];
export const backupProviders: BackupProvider[] = configured.filter((p): p is BackupProvider => p !== null);

const usage = new Map<string, { day: string; count: number }>();
function takeQuota(p: BackupProvider): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const u = usage.get(p.name);
  const count = u && u.day === day ? u.count : 0;
  if (count >= p.dailyLimit) return false;
  usage.set(p.name, { day, count: count + 1 });
  return true;
}

export class BackupError extends Error {
  constructor(message: string, readonly rateLimited = false) {
    super(message);
  }
}

/** True for errors where trying another provider makes sense: quota, rate limit, outage, network. */
export function geminiUnavailable(err: unknown): boolean {
  if (err instanceof ApiError) return [403, 429, 500, 502, 503, 504].includes(err.status) || /quota|exhausted/i.test(err.message);
  const msg = (err as Error)?.message ?? "";
  return err instanceof TypeError || /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|RESOURCE_EXHAUSTED/i.test(msg);
}

async function chat(p: BackupProvider, system: string, user: string, temperature: number): Promise<string> {
  if (!takeQuota(p)) throw new BackupError(`${p.name} daily limit reached`, true);
  const res = await fetch(`${p.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${p.apiKey}`, "Content-Type": "application/json", ...p.extraHeaders },
    body: JSON.stringify({
      model: p.models[0],
      ...(p.models.length > 1 ? { models: p.models } : {}),
      temperature,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 429) throw new BackupError(`${p.name} is rate limited`, true);
  if (!res.ok) throw new BackupError(`${p.name} returned ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new BackupError(`${p.name} returned no content`);
  return content;
}

function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new BackupError("no JSON object");
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * Same contract as generateValidated, on the backup providers: JSON output, zod validation,
 * one corrective retry per provider. The JSON schema is described in the system prompt because
 * not every OpenAI-compatible host supports strict schemas.
 */
export async function backupValidated<T extends z.ZodType>(opts: {
  schema: T;
  jsonSchema: unknown;
  system: string;
  userText: string;
  temperature?: number;
  extraCheck?: (value: z.infer<T>) => string | null;
}): Promise<z.infer<T>> {
  if (backupProviders.length === 0) throw new BackupError("No backup AI is configured.");
  const system = `${opts.system}\n\nReply with ONE JSON object only, matching this JSON Schema exactly:\n${JSON.stringify(opts.jsonSchema)}`;
  let lastProblem = "";
  let allRateLimited = true;
  for (const p of backupProviders) {
    let userText = opts.userText;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = parseJson(await chat(p, system, userText, opts.temperature ?? 0.4));
        const result = opts.schema.safeParse(out);
        allRateLimited = false;
        if (!result.success) {
          lastProblem = result.error.issues
            .slice(0, 6)
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ");
          userText = `${opts.userText}\n\nYour previous JSON failed validation (${lastProblem}). Reply with corrected JSON only.`;
          continue;
        }
        const extra = opts.extraCheck?.(result.data);
        if (extra) {
          lastProblem = extra;
          userText = `${opts.userText}\n\n${extra} Reply with corrected JSON only.`;
          continue;
        }
        console.warn(`[ai] answered by ${p.name}`);
        return result.data;
      } catch (err) {
        lastProblem = (err as Error).message;
        if (!(err instanceof BackupError && err.rateLimited)) allRateLimited = false;
        console.warn(`[ai] ${p.name} failed: ${lastProblem}`);
        break; // try the next provider
      }
    }
  }
  throw new BackupError(
    allRateLimited
      ? "Gemini is out of quota and the free backup AI has hit its limit for today. Try again later or add credits."
      : `Backup AI could not answer: ${lastProblem}`,
    allRateLimited,
  );
}

/** Speech to text on the first backup that has a transcription model (OpenAI-compatible /audio/transcriptions). */
export async function backupTranscribe(wav: Buffer): Promise<string> {
  const p = backupProviders.find((x) => x.transcribeModel);
  if (!p?.transcribeModel) throw new BackupError("Gemini is unavailable and no backup speech-to-text model is set, so spoken answers can't be heard right now.");
  if (!takeQuota(p)) throw new BackupError(`${p.name} daily limit reached`, true);
  const form = new FormData();
  form.append("model", p.transcribeModel);
  form.append("response_format", "json");
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "answer.wav");
  const res = await fetch(`${p.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${p.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 429) throw new BackupError(`${p.name} is rate limited`, true);
  if (!res.ok) throw new BackupError(`${p.name} transcription returned ${res.status}`);
  const data = (await res.json()) as { text?: string };
  return (data.text ?? "").slice(0, 6_000);
}
