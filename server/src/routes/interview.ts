import type { z } from "zod";
import { Router, json } from "express";
import { Behavior, Modality, Type, type FunctionDeclaration, type LiveConnectConfig, type Part } from "@google/genai";
import { env } from "../env.js";
import { requireAuth, userOf } from "../auth.js";
import { limits } from "../limits.js";
import { ai, liveAi, extractJsonObject, generateValidated, synthesizeSpeech, ModelOutputError, type Provider } from "../gemini.js";
import { backupProviders, backupTranscribe, backupValidated, geminiUnavailable } from "../backup.js";
import { toGeminiJsonSchema } from "../schemas.js";
import { keepQuotedFlags, normalizeQuote } from "../text.js";
import {
  companyBriefModelSchema,
  scamCheckModelSchema,
  cvFixBody,
  cvFixSchema,
  firstTurnSchema,
  liveTokenBody,
  relevanceBody,
  relevanceSchema,
  reportBody,
  reportSchema,
  researchBody,
  retakeScoreBody,
  retakeScoreSchema,
  startSessionBody,
  turnAnswerBody,
  turnResultSchema,
  turnStartBody,
} from "../schemas.js";
import { createSession, deleteSession, getSession, SessionError, type InterviewSession } from "../sessions.js";
import { getRole } from "../roles.js";
import {
  CV_SYSTEM,
  RELEVANCE_SYSTEM,
  REPORT_SYSTEM,
  RESEARCH_SYSTEM,
  SCAM_SYSTEM,
  RETAKE_SCORE_SYSTEM,
  TURN_ANSWER_SYSTEM_SUFFIX,
  briefToText,
  fenced,
  interviewSystemPrompt,
  retakeSystemPrompt,
  transcriptText,
} from "../prompts.js";
import { PANELISTS, type CompanyBrief, type ScamCheck, type TranscriptTurn } from "../types.js";
import { guardCvFacts } from "../cvGuard.js";

export const interviewRouter = Router();

const smallJson = json({ limit: "200kb" });
const bigJson = json({ limit: "8mb" });

interviewRouter.use(requireAuth);

/* --------------------------- 1. company research -------------------------- */

const NO_WEB =
  "\n\nYou have NO web access in this run. Use only what the job ad itself says and widely known public facts; write \"Not checked on the web\" where you would otherwise need a search. Do not invent news, figures or people.";

async function researchCompany(jobAd: string): Promise<CompanyBrief> {
  if (!env.GEMINI_SEARCH_ENABLED) throw new SessionError("Company research is switched off (GEMINI_SEARCH_ENABLED=false).", 400);
  try {
    return await researchWithGemini(jobAd);
  } catch (err) {
    if (!geminiUnavailable(err) || backupProviders.length === 0) throw err;
    const brief = await backupValidated({
      schema: companyBriefModelSchema,
      jsonSchema: toGeminiJsonSchema(companyBriefModelSchema),
      system: RESEARCH_SYSTEM + NO_WEB,
      userText: fenced("job_ad", jobAd),
      temperature: 0.2,
    });
    return { ...brief, sources: [], searchedAt: new Date().toISOString(), webChecked: false };
  }
}

async function researchWithGemini(jobAd: string): Promise<CompanyBrief> {
  const res = await ai.models.generateContent({
    model: env.GEMINI_TEXT_MODEL,
    contents: [{ role: "user", parts: [{ text: fenced("job_ad", jobAd) }] }],
    config: { systemInstruction: RESEARCH_SYSTEM, tools: [{ googleSearch: {} }], temperature: 0.2 },
  });
  const text = res.text ?? "";
  const brief = companyBriefModelSchema.parse(extractJsonObject(text));
  const sources = groundingSources(res);
  return { ...brief, sources, searchedAt: new Date().toISOString(), webChecked: true };
}

function groundingSources(res: Awaited<ReturnType<typeof ai.models.generateContent>>) {
  const seen = new Set<string>();
  const sources: { title: string; uri: string }[] = [];
  for (const chunk of res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
    const uri = chunk.web?.uri;
    if (!uri || seen.has(uri) || !/^https:\/\//.test(uri)) continue;
    seen.add(uri);
    sources.push({ title: (chunk.web?.title ?? chunk.web?.domain ?? "Source").slice(0, 160), uri });
    if (sources.length >= 8) break;
  }
  return sources;
}

/** Fake-job scam check. Red flags must quote the ad word for word; any that don't are dropped. */
async function checkForScam(jobAd: string): Promise<ScamCheck> {
  let parsed: z.infer<typeof scamCheckModelSchema>;
  let sources: { title: string; uri: string }[] = [];
  let webChecked = true;
  try {
    ({ parsed, sources } = await scamWithGemini(jobAd));
  } catch (err) {
    if (!geminiUnavailable(err) || backupProviders.length === 0) throw err;
    parsed = await backupValidated({
      schema: scamCheckModelSchema,
      jsonSchema: toGeminiJsonSchema(scamCheckModelSchema),
      system: SCAM_SYSTEM + NO_WEB,
      userText: fenced("job_ad", jobAd),
      temperature: 0,
    });
    webChecked = false;
  }
  const redFlags = keepQuotedFlags(jobAd, parsed.redFlags);
  let risk = parsed.risk;
  if (risk !== "low" && redFlags.length === 0) risk = "low";
  return { ...parsed, risk, redFlags, sources, webChecked };
}

async function scamWithGemini(jobAd: string) {
  const res = await ai.models.generateContent({
    model: env.GEMINI_TEXT_MODEL,
    contents: [{ role: "user", parts: [{ text: fenced("job_ad", jobAd) }] }],
    config: {
      systemInstruction: SCAM_SYSTEM,
      ...(env.GEMINI_SEARCH_ENABLED ? { tools: [{ googleSearch: {} }] } : { responseMimeType: "application/json" }),
      temperature: 0,
    },
  });
  return { parsed: scamCheckModelSchema.parse(extractJsonObject(res.text ?? "")), sources: groundingSources(res) };
}

interviewRouter.post("/scam-check", limits.research, smallJson, async (req, res) => {
  const { jobAd } = researchBody.parse(req.body);
  res.json({ scamCheck: await checkForScam(jobAd) });
});

interviewRouter.post("/research", limits.research, smallJson, async (req, res) => {
  const { jobAd } = researchBody.parse(req.body);
  res.json({ brief: await researchCompany(jobAd) });
});

/* ------------------------------ 2. sessions ------------------------------- */

interviewRouter.post("/sessions", limits.session, smallJson, async (req, res) => {
  const user = userOf(req);
  const body = startSessionBody.parse(req.body);
  let jobAd = body.jobAd;
  let role: InterviewSession["role"] = null;
  if (body.roleId) {
    const r = await getRole(body.roleId);
    if (!r) throw new SessionError("That role no longer exists.", 404);
    role = { id: r.id, title: r.title, company: r.company, questions: r.questions };
    jobAd = `${r.title} at ${r.company}\n\n${r.description}`;
  }
  if (jobAd.length < 30) throw new SessionError("Paste a job ad or pick a role.", 400);

  let companyBrief: CompanyBrief | null = null;
  let researchError: string | null = null;
  let scamCheck: ScamCheck | null = null;
  // Organisation roles come from a signed-in organisation, so only pasted ads get the scam check.
  const [brief, scam] = await Promise.allSettled([
    body.research && env.GEMINI_SEARCH_ENABLED ? researchCompany(jobAd) : Promise.resolve(null),
    role ? Promise.resolve(null) : checkForScam(jobAd),
  ]);
  if (brief.status === "fulfilled") companyBrief = brief.value;
  else {
    researchError = "Company research didn't work this time, so the panel will use the job ad only.";
    console.warn("[research]", (brief.reason as Error)?.message);
  }
  if (scam.status === "fulfilled") scamCheck = scam.value;
  else console.warn("[scam-check]", (scam.reason as Error)?.message);
  const s = createSession({ uid: user.uid, jobAd, cv: body.cv, companyBrief, role });
  res.json({
    sessionId: s.id,
    companyBrief,
    researchError,
    scamCheck,
    scamCheckFailed: !role && !scamCheck,
    role: role ? { id: role.id, title: role.title, company: role.company, mustAskCount: role.questions.filter((q) => q.mustAsk).length } : null,
    maxSessionMinutes: env.MAX_SESSION_MINUTES,
  });
});

interviewRouter.delete("/sessions/:id", (req, res) => {
  deleteSession(String(req.params.id), userOf(req).uid);
  res.status(204).end();
});

/* ------------------------- 3. Live API ephemeral token ------------------------- */

const setSpeakerFn: FunctionDeclaration = {
  name: "set_speaker",
  description: "Call this right before a panelist starts speaking, so the app can show who is talking.",
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      panelist: { type: Type.STRING, enum: ["thandi", "sipho", "ceo"] },
      kind: { type: Type.STRING, enum: ["intro", "question", "follow_up", "interruption", "closing"] },
      question_number: { type: Type.INTEGER, description: "Number of the main question being asked (1-10). Repeat the number for follow-ups." },
    },
    required: ["panelist", "kind"],
  },
};

const endInterviewFn: FunctionDeclaration = {
  name: "end_interview",
  description: "Call once, after the closing line, when the interview (or retake) is finished.",
  behavior: Behavior.NON_BLOCKING,
  parameters: { type: Type.OBJECT, properties: { reason: { type: Type.STRING } } },
};

function liveConfigFor(s: InterviewSession, mode: "interview" | "retake"): LiveConnectConfig {
  const system = mode === "interview" ? interviewSystemPrompt(s, "live") : retakeSystemPrompt(s, "live");
  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: { parts: [{ text: system }] },
    tools: [{ functionDeclarations: [setSpeakerFn, endInterviewFn] }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: env.LIVE_VOICE } } },
    // Audio + video sessions are short by default; compression and resumption let the interview run ~10 minutes.
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: {},
    realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 900, prefixPaddingMs: 200 } },
  };
}

interviewRouter.post("/live-token", limits.liveToken, smallJson, async (req, res) => {
  const user = userOf(req);
  const { sessionId, mode } = liveTokenBody.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (mode === "retake" && !s.report) throw new SessionError("Finish the interview and get a report first.", 400);
  if (s.liveTokensIssued >= 12) throw new SessionError("This session has used all its live connections. Start a new interview.", 429);
  const now = Date.now();
  const minutes = mode === "retake" ? Math.min(3, env.MAX_SESSION_MINUTES) : env.MAX_SESSION_MINUTES;
  const config = liveConfigFor(s, mode);
  const token = await liveAi.authTokens.create({
    config: {
      uses: 1, // one session; resuming that same session (after a server GoAway) does not count as a new use
      expireTime: new Date(now + minutes * 60_000).toISOString(),
      newSessionExpireTime: new Date(now + 60_000).toISOString(),
      liveConnectConstraints: { model: env.GEMINI_LIVE_MODEL, config },
      httpOptions: { apiVersion: env.GEMINI_LIVE_API_VERSION },
    },
  });
  if (!token.name) throw new ModelOutputError("Gemini did not return a live token.");
  s.liveTokensIssued++;
  res.json({
    token: token.name,
    model: env.GEMINI_LIVE_MODEL,
    apiVersion: env.GEMINI_LIVE_API_VERSION,
    expiresAt: now + minutes * 60_000,
    maxMinutes: mode === "retake" ? 2 : env.MAX_SESSION_MINUTES,
    // Same config as the token constraints; sent so the browser's connect() matches the locked config exactly.
    config,
  });
});

/* -------------------- 4. mid-answer off-topic check (live) -------------------- */

interviewRouter.post("/relevance", limits.relevance, smallJson, async (req, res) => {
  const user = userOf(req);
  const body = relevanceBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  const verdict = await generateValidated({
    schema: relevanceSchema,
    system: RELEVANCE_SYSTEM,
    temperature: 0,
    parts: [{ text: `${fenced("job_ad", s.jobAd.slice(0, 3000))}\nQuestion: ${body.question}\n${fenced("transcript", body.answerSoFar)}` }],
  });
  res.json(verdict);
});

/* ----------------------- 5. turn-based fallback mode ----------------------- */

function turnHistory(s: InterviewSession, mode: "interview" | "retake") {
  return mode === "interview" ? s.transcript : (s.retakeTranscript ??= []);
}

// Each panelist has their own TTS voice in turn-based mode. Set TTS_VOICE_* in .env to change them.
function panelVoice(panelist: keyof typeof PANELISTS): string {
  return { thandi: env.TTS_VOICE_THANDI, sipho: env.TTS_VOICE_SIPHO, ceo: env.TTS_VOICE_CEO }[panelist];
}

async function speak(panelist: keyof typeof PANELISTS, text: string) {
  try {
    return await synthesizeSpeech(text, panelVoice(panelist));
  } catch (err) {
    console.warn("[tts]", (err as Error).message);
    return null; // the client falls back to the browser's own speech voice
  }
}

interviewRouter.post("/turn/start", limits.turn, smallJson, async (req, res) => {
  const user = userOf(req);
  const { sessionId, mode } = turnStartBody.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (mode === "retake" && !s.report) throw new SessionError("Finish the interview first.", 400);
  const history = turnHistory(s, mode);
  history.length = 0;
  if (mode === "interview") s.questionCount = 0;
  const system = mode === "interview" ? interviewSystemPrompt(s, "turn") : retakeSystemPrompt(s, "turn");
  let provider: Provider = "gemini";
  const first = await generateValidated({
    schema: firstTurnSchema,
    system,
    temperature: 0.7,
    onProvider: (p) => (provider = p),
    parts: [{ text: "Start now. Return the first speaker and their exact opening line (which ends with the first question)." }],
  });
  history.push({ speaker: first.nextSpeaker, text: first.text, t: 0 });
  if (mode === "interview") s.questionCount = 1;
  const audio = await speak(first.nextSpeaker, first.text);
  res.json({ speaker: first.nextSpeaker, kind: "question", text: first.text, audio, interviewComplete: false, provider });
});

interviewRouter.post("/turn/answer", limits.turn, bigJson, async (req, res) => {
  const user = userOf(req);
  const body = turnAnswerBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  const history = turnHistory(s, body.mode);
  if (history.length === 0) throw new SessionError("Start the interview first.", 400);
  const buf = Buffer.from(body.audioWavBase64, "base64");
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WAVE") {
    throw new SessionError("The answer audio must be a WAV recording.", 400);
  }
  const system =
    (body.mode === "interview" ? interviewSystemPrompt(s, "turn") : retakeSystemPrompt(s, "turn")) + TURN_ANSWER_SYSTEM_SUFFIX;
  const status =
    body.mode === "interview"
      ? `Main questions asked so far: ${s.questionCount}. ${s.questionCount >= 10 ? "That is the maximum: close the interview now." : s.questionCount >= 8 ? "You may close after this one if the interview feels complete." : ""}`
      : "This is the retake.";
  const parts: Part[] = [
    { text: `${fenced("transcript", transcriptText(history))}\n${status}\n${body.cutOff ? "The candidate's answer was CUT OFF at the time limit." : ""}\nThe candidate's latest answer is the audio below.` },
    { inlineData: { mimeType: "audio/wav", data: body.audioWavBase64 } },
  ];
  let provider: Provider = "gemini";
  const result = await generateValidated({
    schema: turnResultSchema,
    system,
    parts,
    temperature: 0.6,
    onProvider: (p) => (provider = p),
    // Backup models can't hear audio, so the answer is transcribed first and sent as text.
    backupNote: async () => `Transcript of the candidate's spoken answer (set answerTranscript to exactly this):\n${fenced("answer", await backupTranscribe(buf))}`,
  });
  const elapsed = Date.now() - s.createdAt;
  if (result.answerTranscript.trim()) history.push({ speaker: "candidate", text: result.answerTranscript.trim(), t: elapsed });
  history.push({ speaker: result.nextSpeaker, text: result.text, t: elapsed });
  if (body.mode === "interview" && result.kind === "question") s.questionCount++;
  const forceEnd = body.mode === "interview" ? s.questionCount > 11 : history.length > 8;
  const audio = await speak(result.nextSpeaker, result.text);
  res.json({
    answerTranscript: result.answerTranscript,
    speaker: result.nextSpeaker,
    kind: result.kind,
    text: result.text,
    audio,
    interviewComplete: result.interviewComplete || forceEnd,
    transcript: history,
    provider,
  });
});

/* ------------------------------- 6. report -------------------------------- */


function chooseTranscript(s: InterviewSession, fromClient: TranscriptTurn[] | undefined, mode: "interview" | "retake") {
  const server = turnHistory(s, mode);
  // Turn-based mode builds the transcript on the server; live mode builds it in the browser.
  return server.length > 0 ? server : (fromClient ?? []);
}

interviewRouter.post("/report", limits.report, bigJson, async (req, res) => {
  const user = userOf(req);
  const body = reportBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  const transcript = chooseTranscript(s, body.transcript, "interview");
  const candidateLines = transcript.filter((t) => t.speaker === "candidate" && t.text.split(/\s+/).length >= 4);
  if (candidateLines.length < 1) throw new SessionError("There isn't enough of your answers in the transcript to score yet.", 400);
  s.transcript = transcript; // kept in memory for the CV fixer and retake, dropped when the session expires
  const candidateText = normalizeQuote(candidateLines.map((t) => t.text).join(" "));

  const parts: Part[] = [
    {
      text: [
        fenced("job_ad", s.jobAd),
        fenced("cv", s.cv),
        fenced("company_brief", briefToText(s.companyBrief)),
        fenced("transcript", transcriptText(transcript)),
        body.frames.length
          ? `Below are ${body.frames.length} camera frames of the candidate sampled evenly through the interview, for the eye contact score.`
          : "No camera frames were provided.",
      ].join("\n\n"),
    },
    ...body.frames.map((data) => ({ inlineData: { mimeType: "image/jpeg", data } })),
  ];
  const raw = await generateValidated({
    schema: reportSchema,
    system: REPORT_SYSTEM,
    parts,
    temperature: 0.3,
    backupNote: "The camera frames could not be sent to this model. Set scores.eyeContact to 50 and say in eyeContactNote that eye contact could not be checked this time.",
    extraCheck: (r) =>
      candidateText.includes(normalizeQuote(r.weakest.answerQuote))
        ? null
        : "weakest.answerQuote is not an exact excerpt of the candidate's own lines in the transcript.",
  });
  // Server-side scoring rule: the overall score must stay close to the four dimension scores,
  // so text that talks the model into a high "overall" can't move it far on its own.
  const mean = (raw.scores.clarity + raw.scores.relevance + raw.scores.confidence + raw.scores.eyeContact) / 4;
  const report = { ...raw, overall: Math.round(Math.min(100, Math.max(0, Math.min(mean + 10, Math.max(mean - 10, raw.overall))))) };
  s.report = report;
  s.retakeTranscript = [];
  res.json({ report, transcript });
});

/* ------------------------------ 7. retake score ----------------------------- */

interviewRouter.post("/retake/score", limits.report, smallJson, async (req, res) => {
  const user = userOf(req);
  const body = retakeScoreBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  if (!s.report) throw new SessionError("Get your report first.", 400);
  const retake = chooseTranscript(s, body.transcript, "retake");
  const newAnswer = retake.filter((t) => t.speaker === "candidate").map((t) => t.text).join(" ").trim();
  if (newAnswer.split(/\s+/).length < 4) throw new SessionError("I couldn't hear enough of your new answer to score it.", 400);
  const quote = normalizeQuote(s.report.weakest.answerQuote);
  const original =
    s.transcript.find((t) => t.speaker === "candidate" && normalizeQuote(t.text).includes(quote))?.text ?? s.report.weakest.answerQuote;
  const result = await generateValidated({
    schema: retakeScoreSchema,
    system: RETAKE_SCORE_SYSTEM,
    temperature: 0,
    parts: [
      {
        text: `${fenced("job_ad", s.jobAd.slice(0, 6000))}\nQuestion: ${s.report.weakest.question}\n${fenced("transcript", `ORIGINAL ANSWER:\n${original}\n\nNEW ANSWER:\n${newAnswer}`)}`,
      },
    ],
  });
  s.retakesUsed++;
  res.json({ ...result, delta: result.newScore - result.originalScore, newAnswer });
});

/* -------------------------------- 8. CV fixer ------------------------------- */

interviewRouter.post("/cv-fix", limits.cv, smallJson, async (req, res) => {
  const user = userOf(req);
  const { sessionId } = cvFixBody.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (!s.report) throw new SessionError("Get your report first.", 400);
  const candidateAnswers = s.transcript.filter((t) => t.speaker === "candidate");
  const fixed = await generateValidated({
    schema: cvFixSchema,
    system: CV_SYSTEM,
    temperature: 0.3,
    parts: [
      {
        text: [
          fenced("job_ad", s.jobAd),
          fenced("company_brief", briefToText(s.companyBrief)),
          fenced("cv", s.cv),
          fenced("transcript", transcriptText(candidateAnswers)),
          `Interview feedback to use when choosing emphasis: strengths: ${s.report.strengths.join("; ")}. Improvements: ${s.report.improvements.join("; ")}.`,
        ].join("\n\n"),
      },
    ],
  });
  const { cv, warnings } = guardCvFacts(fixed, `${s.cv}\n${candidateAnswers.map((t) => t.text).join("\n")}`);
  res.json({ cv, warnings, originalCv: s.cv });
});
