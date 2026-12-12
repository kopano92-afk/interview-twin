import { GoogleGenAI, type Content, type Part } from "@google/genai";
import type { z } from "zod";
import { env } from "./env.js";
import { toGeminiJsonSchema } from "./schemas.js";
import { backupProviders, backupValidated, geminiUnavailable } from "./backup.js";

export const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

/** The ephemeral-token endpoint lives on the Live API version (v1alpha at the time of writing). */
export const liveAi = new GoogleGenAI({
  apiKey: env.GEMINI_API_KEY,
  httpOptions: { apiVersion: env.GEMINI_LIVE_API_VERSION },
});

export class ModelOutputError extends Error {}

/**
 * Calls the text model with a strict JSON schema, then validates the result with zod.
 * Retries once with the validation error fed back if the model's JSON does not pass.
 */
export type Provider = "gemini" | "backup";

export async function generateValidated<T extends z.ZodType>(opts: {
  schema: T;
  system: string;
  parts: Part[];
  temperature?: number;
  extraCheck?: (value: z.infer<T>) => string | null;
  /** Text to use instead of non-text parts (audio, images) when a backup model answers. */
  backupNote?: string | (() => Promise<string>);
  onProvider?: (p: Provider) => void;
}): Promise<z.infer<T>> {
  try {
    const out = await generateWithGemini(opts);
    opts.onProvider?.("gemini");
    return out;
  } catch (err) {
    if (!geminiUnavailable(err) || backupProviders.length === 0) throw err;
    console.warn("[ai] Gemini unavailable, trying backup:", (err as Error).message);
    const note = typeof opts.backupNote === "function" ? await opts.backupNote() : (opts.backupNote ?? "");
    const userText = [...opts.parts.filter((p) => typeof p.text === "string").map((p) => p.text as string), note]
      .filter(Boolean)
      .join("\n\n");
    const out = await backupValidated({
      schema: opts.schema,
      jsonSchema: toGeminiJsonSchema(opts.schema),
      system: opts.system,
      userText,
      temperature: opts.temperature,
      extraCheck: opts.extraCheck,
    });
    opts.onProvider?.("backup");
    return out;
  }
}

async function generateWithGemini<T extends z.ZodType>(opts: {
  schema: T;
  system: string;
  parts: Part[];
  temperature?: number;
  extraCheck?: (value: z.infer<T>) => string | null;
}): Promise<z.infer<T>> {
  const jsonSchema = toGeminiJsonSchema(opts.schema);
  const contents: Content[] = [{ role: "user", parts: opts.parts }];
  let lastProblem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await ai.models.generateContent({
      model: env.GEMINI_TEXT_MODEL,
      contents,
      config: {
        systemInstruction: opts.system,
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema,
        temperature: opts.temperature ?? 0.4,
      },
    });
    const text = res.text ?? "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      lastProblem = "The response was not valid JSON.";
      contents.push({ role: "model", parts: [{ text }] }, { role: "user", parts: [{ text: `${lastProblem} Reply again with only the JSON object.` }] });
      continue;
    }
    const result = opts.schema.safeParse(parsed);
    if (!result.success) {
      lastProblem = result.error.issues
        .slice(0, 6)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
      contents.push(
        { role: "model", parts: [{ text }] },
        { role: "user", parts: [{ text: `That JSON failed validation (${lastProblem}). Fix it and reply with only the corrected JSON.` }] },
      );
      continue;
    }
    const extra = opts.extraCheck?.(result.data);
    if (extra) {
      lastProblem = extra;
      contents.push({ role: "model", parts: [{ text }] }, { role: "user", parts: [{ text: `${extra} Fix it and reply with only the corrected JSON.` }] });
      continue;
    }
    return result.data;
  }
  throw new ModelOutputError(`The AI's answer did not pass validation: ${lastProblem}`);
}

/** Pulls the first JSON object out of free text (used where a schema can't be combined with tools). */
export function extractJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new ModelOutputError("No JSON object in the model's answer.");
  return JSON.parse(candidate.slice(start, end + 1));
}

/** Text-to-speech for the turn-based fallback. Returns raw 16-bit PCM (base64) and its sample rate. */
export async function synthesizeSpeech(text: string, voiceName: string): Promise<{ pcmBase64: string; sampleRate: number }> {
  const res = await ai.models.generateContent({
    model: env.GEMINI_TTS_MODEL,
    contents: [{ role: "user", parts: [{ text }] }],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
    },
  });
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  const data = part?.inlineData?.data;
  if (!data) throw new ModelOutputError("The text-to-speech model returned no audio.");
  const mime = part?.inlineData?.mimeType ?? "";
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
  if (mime.includes("wav")) {
    // Strip a RIFF header if the model sends WAV instead of raw PCM.
    const buf = Buffer.from(data, "base64");
    const dataIdx = buf.indexOf("data");
    if (dataIdx > 0) {
      const sampleRate = buf.readUInt32LE(24);
      return { pcmBase64: buf.subarray(dataIdx + 8).toString("base64"), sampleRate };
    }
  }
  return { pcmBase64: data, sampleRate: Number.isFinite(rate) ? rate : 24000 };
}
