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
  negotiationSystemPrompt,
  retakeSystemPrompt,
  retakeTarget,
  transcriptText,
} from "../prompts.js";
import { PANELISTS, type CompanyBrief, type ScamCheck, type TranscriptTurn } from "../types.js";
import { guardCvFacts } from "../cvGuard.js";
import { PlanError, accountOf, requireFeature, upsell, use, withUsage } from "../entitlements.js";
import { PLANS, decide, effectivePlan, featuresOf, minutesFor, type Counter, type Feature } from "../plans.js";
import { store } from "../store.js";
import { deliveryStats } from "../delivery.js";
import type { InterviewMode, Report } from "../schemas.js";

export const interviewRouter = Router();

const smallJson = json({ limit: "200kb" });
const bigJson = json({ limit: "8mb" });

interviewRouter.use(requireAuth);

/* --------------------------- 1. company research -------------------------- */

const NO_WEB =
  "\n\nYou have NO web access in this run. Use only what the job ad itself says and widely known public facts; write \"Not checked on the web\" where you would otherwise need a search. Do not invent news, figures or people.";

/** Company research. Without the deep dive (Pro), the candidate's own question list is left out. */
async function researchCompany(jobAd: string, deep = true): Promise<CompanyBrief> {
  const brief = await researchCompanyFull(jobAd);
  return deep ? brief : { ...brief, questionsToAsk: [], whatTheyLookFor: [] };
}

async function researchCompanyFull(jobAd: string): Promise<CompanyBrief> {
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

export function groundingSources(res: Awaited<ReturnType<typeof ai.models.generateContent>>) {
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
  const scamCheck = await withUsage(userOf(req).uid, ["safetyChecks"], () => checkForScam(jobAd));
  res.json({ scamCheck });
});

interviewRouter.post("/research", limits.research, smallJson, async (req, res) => {
  const { jobAd } = researchBody.parse(req.body);
  const account = await requireFeature(userOf(req).uid, "research");
  res.json({ brief: await researchCompany(jobAd, featuresOf(account, Date.now()).has("deepDive")) });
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

  // What the plan allows. Everything below is decided here on the server; the client only asks.
  const now = Date.now();
  const account = await accountOf(user.uid);
  const plan = effectivePlan(account, now);
  const features = featuresOf(account, now);
  if ((body.style !== "standard" || body.industry !== "general") && !features.has("panelStyles")) {
    throw new PlanError(`Panel styles and industry panels aren't part of the ${plan.name} plan.${upsell("Upgrade to use them.")}`, "panelStyles");
  }
  const used = await store().getUsage(user.uid, now);
  const liveLeft = decide(account, used, "liveInterviews", now).ok;
  let transport: "live" | "standard";
  if (body.mode === "standard") transport = "standard";
  else if (body.mode === "live") {
    if (!liveLeft) {
      throw new PlanError(
        `You have no live panel interviews left on the ${plan.name} plan this month. Choose Standard mode${env.PAYMENTS_ENABLED ? ", upgrade, or buy an Interview Day Pack" : " instead"}.`,
        "liveInterviews",
      );
    }
    transport = "live";
  } else transport = liveLeft ? "live" : "standard";
  const counters: Counter[] = transport === "live" ? ["interviews", "liveInterviews"] : ["interviews"];
  const credit = await use(user.uid, counters);
  const interviewFrom = credit.parts.find((p) => p.counter === "interviews");
  const fromPack = interviewFrom?.from === "pack";
  const minutes = Math.min(
    env.MAX_SESSION_MINUTES,
    minutesFor(account, fromPack && interviewFrom?.packId ? { ok: true, from: "pack", packId: interviewFrom.packId } : { ok: true, from: "plan" }, now),
  );

  try {
    let companyBrief: CompanyBrief | null = null;
    let researchError: string | null = null;
    let scamCheck: ScamCheck | null = null;
    const wantResearch = body.research && env.GEMINI_SEARCH_ENABLED && features.has("research");
    // Organisation roles come from a signed-in organisation, so only pasted ads get the scam check.
    // The scam check that comes with an interview is included; it doesn't use a safety check.
    const [brief, scam] = await Promise.allSettled([
      wantResearch ? researchCompany(jobAd, features.has("deepDive")) : Promise.resolve(null),
      role ? Promise.resolve(null) : checkForScam(jobAd),
    ]);
    if (brief.status === "fulfilled") companyBrief = brief.value;
    else {
      researchError = "Company research didn't work this time, so the panel will use the job ad only.";
      console.warn("[research]", (brief.reason as Error)?.message);
    }
    if (scam.status === "fulfilled") scamCheck = scam.value;
    else console.warn("[scam-check]", (scam.reason as Error)?.message);
    const taster = plan.id === "free" && !fromPack;
    const s = createSession({
      uid: user.uid,
      jobAd,
      cv: body.cv,
      companyBrief,
      role,
      credit,
      tier: {
        planId: plan.id,
        minutes,
        questions: Math.max(3, Math.min(10, Math.round(minutes))),
        transport,
        features: [...features],
        style: body.style,
        industry: body.industry,
        taster,
      },
    });
    res.json({
      sessionId: s.id,
      companyBrief,
      researchError,
      researchSkipped: body.research && !features.has("research") ? "Company research comes with the Starter plan and up." : null,
      scamCheck,
      scamCheckFailed: !role && !scamCheck,
      role: role ? { id: role.id, title: role.title, company: role.company, mustAskCount: role.questions.filter((q) => q.mustAsk).length } : null,
      maxSessionMinutes: minutes,
      transport,
      plan: plan.id,
      taster,
      style: body.style,
      industry: body.industry,
      features: [...features],
    });
  } catch (err) {
    // Nothing was delivered, so the interview goes back to the user's allowance.
    await store().release(user.uid, credit, Date.now());
    throw err;
  }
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

function systemFor(s: InterviewSession, mode: InterviewMode, transport: "live" | "turn") {
  if (mode === "retake") return retakeSystemPrompt(s, transport);
  if (mode === "negotiation") return negotiationSystemPrompt(s, transport);
  return interviewSystemPrompt(s, transport);
}

/** Minutes allowed for each kind of round. */
function minutesOf(s: InterviewSession, mode: InterviewMode) {
  if (mode === "retake") return 2;
  if (mode === "negotiation") return 5;
  return s.tier.minutes;
}

/**
 * Checks a retake or negotiation is allowed and charges it once per round (reconnecting the same
 * round never charges again). Returns a function that gives the charge back if starting fails.
 */
async function startRound(s: InterviewSession, mode: InterviewMode, answerIndex: number | undefined): Promise<() => Promise<void>> {
  const none = async () => {};
  if (mode === "interview") return none;
  const features = new Set<Feature>(s.tier.features);
  // Features bought after the session started count too.
  for (const f of featuresOf(await accountOf(s.uid), Date.now())) features.add(f);
  if (mode === "retake") {
    if (!s.report) throw new SessionError("Finish the interview and get a report first.", 400);
    if (answerIndex !== undefined && answerIndex !== s.retakeTarget) {
      if (!features.has("retakeAny")) throw new PlanError("Retaking any question is part of the Pro plan. On your plan you can retake your weakest answer.", "retakeAny");
      if (!s.report.answers[answerIndex]) throw new SessionError("That answer isn't in your report.", 400);
      if (s.retakeCharged) throw new SessionError("Finish the retake you started first.", 409);
      s.retakeTarget = answerIndex;
    }
    if (answerIndex === undefined && !s.retakeCharged) s.retakeTarget = -1;
    if (s.retakeCharged) return none;
    const credit = await use(s.uid, ["retakes"]);
    s.retakeCharged = true;
    return async () => {
      s.retakeCharged = false;
      await store().release(s.uid, credit, Date.now());
    };
  }
  // negotiation
  if (!features.has("salaryCoach")) throw new PlanError("Negotiation practice is part of the salary coach on the Pro plan.", "salaryCoach");
  if (s.negotiationCharged) return none;
  const credit = await use(s.uid, ["negotiations"]);
  s.negotiationCharged = true;
  return async () => {
    s.negotiationCharged = false;
    await store().release(s.uid, credit, Date.now());
  };
}

function liveConfigFor(s: InterviewSession, mode: InterviewMode): LiveConnectConfig {
  const system = systemFor(s, mode, "live");
  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: { parts: [{ text: system }] },
    tools: [{ functionDeclarations: [setSpeakerFn, endInterviewFn] }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: env.LIVE_VOICE } } },
    // Live re-bills the whole context every turn, so a sliding window keeps each turn's cost flat
    // (the system prompt is always kept). Resumption lets a dropped connection carry on.
    contextWindowCompression: { triggerTokens: "24000", slidingWindow: { targetTokens: "12000" } },
    sessionResumption: {},
    realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 900, prefixPaddingMs: 200 } },
  };
}

interviewRouter.post("/live-token", limits.liveToken, smallJson, async (req, res) => {
  const user = userOf(req);
  const { sessionId, mode, answerIndex } = liveTokenBody.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (s.tier.transport !== "live") {
    throw new PlanError(`This interview was started in Standard mode.${upsell("Live panel interviews come with Pro, Max or an Interview Day Pack.")}`, "liveInterviews");
  }
  if (s.liveTokensIssued >= 12) throw new SessionError("This session has used all its live connections. Start a new interview.", 429);
  const refund = await startRound(s, mode, answerIndex);
  try {
    const now = Date.now();
    const minutes = minutesOf(s, mode);
    const config = liveConfigFor(s, mode);
    const token = await liveAi.authTokens.create({
      config: {
        uses: 1, // one session; resuming that same session (after a server GoAway) does not count as a new use
        // The token stops working one minute after the round's limit, whatever the browser does.
        expireTime: new Date(now + (minutes + 1) * 60_000).toISOString(),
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
      expiresAt: now + (minutes + 1) * 60_000,
      maxMinutes: minutes,
      // 0 means no camera video goes to Gemini Live (audio only, much cheaper). The report still sees sampled frames.
      videoFps: env.LIVE_VIDEO_FPS,
      // Same config as the token constraints; sent so the browser's connect() matches the locked config exactly.
      config,
    });
  } catch (err) {
    await refund();
    throw err;
  }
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

function turnHistory(s: InterviewSession, mode: InterviewMode) {
  if (mode === "negotiation") return (s.negotiationTranscript ??= []);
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
  const { sessionId, mode, answerIndex } = turnStartBody.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (mode === "interview" && s.turnStartedAt && s.report) throw new SessionError("This interview is finished. Start a new one to practise again.", 409);
  if (mode === "interview" && s.turnStartedAt && Date.now() - s.turnStartedAt > s.tier.minutes * 60_000) {
    throw new SessionError("This interview's time is up. Get your report, or start a new interview.", 409);
  }
  const refund = await startRound(s, mode, answerIndex);
  try {
    const history = turnHistory(s, mode);
    history.length = 0;
    if (mode === "interview") {
      s.questionCount = 0;
      // Restarting keeps the original start time, so the limit can't be reset by starting again.
      s.turnStartedAt ??= Date.now();
    } else s.roundStartedAt = Date.now();
    const system = systemFor(s, mode, "turn");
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
    res.json({ speaker: first.nextSpeaker, kind: "question", text: first.text, audio, interviewComplete: false, provider, maxMinutes: minutesOf(s, mode) });
  } catch (err) {
    await refund();
    throw err;
  }
});

/** Time left in this round, from the server's clock (never the browser's). */
function roundClock(s: InterviewSession, mode: InterviewMode) {
  const start = mode === "interview" ? s.turnStartedAt : s.roundStartedAt;
  const limitMs = minutesOf(s, mode) * 60_000;
  const elapsed = start ? Date.now() - start : 0;
  return { elapsed, timeUp: elapsed >= limitMs, hardStop: elapsed >= limitMs + 90_000 };
}

interviewRouter.post("/turn/answer", limits.turn, bigJson, async (req, res) => {
  const user = userOf(req);
  const body = turnAnswerBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  const history = turnHistory(s, body.mode);
  if (history.length === 0) throw new SessionError("Start the interview first.", 400);
  const clock = roundClock(s, body.mode);
  if (clock.hardStop) throw new SessionError("Time is up for this round. Your report is ready to make.", 409);
  const buf = Buffer.from(body.audioWavBase64, "base64");
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WAVE") {
    throw new SessionError("The answer audio must be a WAV recording.", 400);
  }
  const system = systemFor(s, body.mode, "turn") + TURN_ANSWER_SYSTEM_SUFFIX;
  const target = s.tier.questions;
  const status = clock.timeUp
    ? "[CONTROL] TIME_UP: the time limit is reached. Your next line must be the closing line, with interviewComplete true."
    : body.mode === "interview"
      ? `Main questions asked so far: ${s.questionCount} of ${target}. ${s.questionCount >= target ? "That is the maximum: close the interview now." : s.questionCount >= target - 1 ? "You may close after this one if the interview feels complete." : ""}`
      : body.mode === "negotiation"
        ? "This is the negotiation practice."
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
  const elapsed = clock.elapsed;
  if (result.answerTranscript.trim()) history.push({ speaker: "candidate", text: result.answerTranscript.trim(), t: elapsed });
  history.push({ speaker: result.nextSpeaker, text: result.text, t: elapsed });
  if (body.mode === "interview" && result.kind === "question") s.questionCount++;
  const forceEnd = clock.timeUp || (body.mode === "interview" ? s.questionCount > s.tier.questions + 1 : history.length > (body.mode === "negotiation" ? 16 : 8));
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


function chooseTranscript(s: InterviewSession, fromClient: TranscriptTurn[] | undefined, mode: InterviewMode) {
  const server = turnHistory(s, mode);
  // Turn-based mode builds the transcript on the server; live mode builds it in the browser.
  return server.length > 0 ? server : (fromClient ?? []);
}

interviewRouter.post("/report", limits.report, bigJson, async (req, res) => {
  const user = userOf(req);
  const body = reportBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  if (s.report) {
    // One report per interview: asking again returns the same one (and costs nothing).
    res.json(shapeReport(s, s.report, s.transcript));
    return;
  }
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
          ? `Below are ${body.frames.length} camera frames of the candidate sampled evenly through the interview, numbered 1 to ${body.frames.length} in order, for the eye contact score and body language notes.`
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
    backupNote: "The camera frames could not be sent to this model. Set scores.eyeContact to 50, say in eyeContactNote that eye contact could not be checked this time, and leave bodyLanguage empty.",
    extraCheck: (r) =>
      candidateText.includes(normalizeQuote(r.weakest.answerQuote))
        ? null
        : "weakest.answerQuote is not an exact excerpt of the candidate's own lines in the transcript.",
  });
  // Server-side scoring rule: the overall score must stay close to the four dimension scores,
  // so text that talks the model into a high "overall" can't move it far on its own.
  const mean = (raw.scores.clarity + raw.scores.relevance + raw.scores.confidence + raw.scores.eyeContact) / 4;
  const report: Report = {
    ...raw,
    overall: Math.round(Math.min(100, Math.max(0, Math.min(mean + 10, Math.max(mean - 10, raw.overall))))),
    // Per-answer reviews only count when the quote really is the candidate's own words.
    answers: raw.answers.filter((a) => candidateText.includes(normalizeQuote(a.answerQuote))),
    bodyLanguage: raw.bodyLanguage.filter((b) => b.frame <= body.frames.length),
  };
  s.report = report;
  s.frameTimes = body.frameTimes;
  s.retakeTranscript = [];
  const stats = deliveryStats(transcript);

  // Progress tracker: keep only scores and a short label, never the transcript or CV.
  if (s.tier.features.includes("progress")) {
    const label = (s.role ? `${s.role.title} at ${s.role.company}` : (s.companyBrief?.companyName && s.companyBrief.companyName !== "Unknown" ? s.companyBrief.companyName : s.jobAd.split("\n")[0] ?? "Interview")).slice(0, 80);
    const minutes = Math.round((transcript.at(-1)?.t ?? 0) / 60_000);
    await store()
      .addHistory(user.uid, {
        at: Date.now(),
        label,
        mode: s.tier.transport,
        minutes,
        overall: report.overall,
        scores: report.scores,
        fillerPerMin: stats.fillersPerMinute,
        wordsPerMin: stats.wordsPerMinute ?? undefined,
      })
      .catch((err) => console.warn("[progress] couldn't save", (err as Error).message));
  }
  res.json(shapeReport(s, report, transcript));
});

/**
 * Cuts the report down to what the plan includes. The model always writes the full report
 * (same cost), and the server decides what the user sees.
 */
function shapeReport(s: InterviewSession, report: Report, transcript: TranscriptTurn[]) {
  const f = new Set<Feature>(s.tier.features);
  const stats = f.has("deliveryStats") ? deliveryStats(transcript) : null;
  if (!f.has("fullReport")) {
    return {
      report: {
        overall: report.overall,
        scores: report.scores,
        eyeContactNote: report.eyeContactNote,
        summary: report.summary,
        strengths: report.strengths.slice(0, 1),
        improvements: report.improvements.slice(0, 1),
        weakest: null,
        answers: [],
        bodyLanguage: [],
      },
      transcript,
      limited: true,
      delivery: null,
      tier: { plan: s.tier.planId, features: s.tier.features, taster: s.tier.taster },
    };
  }
  const weakNorm = normalizeQuote(report.weakest.answerQuote);
  return {
    report: {
      ...report,
      // "Stronger version" of every answer is Pro; lower plans get it for the weakest answer only.
      answers: report.answers.map((a) =>
        f.has("betterAnswers") || normalizeQuote(a.answerQuote) === weakNorm ? a : { ...a, better: null },
      ),
      bodyLanguage: f.has("bodyLanguage")
        ? report.bodyLanguage.map((b) => ({ ...b, t: s.frameTimes?.[b.frame - 1] ?? null }))
        : [],
    },
    transcript,
    limited: false,
    delivery: stats,
    tier: { plan: s.tier.planId, features: s.tier.features, taster: s.tier.taster },
  };
}

/* ------------------------------ 7. retake score ----------------------------- */

interviewRouter.post("/retake/score", limits.report, smallJson, async (req, res) => {
  const user = userOf(req);
  const body = retakeScoreBody.parse(req.body);
  const s = getSession(body.sessionId, user.uid);
  if (!s.report) throw new SessionError("Get your report first.", 400);
  if (!s.retakeCharged) throw new SessionError("Start a retake first.", 400);
  const retake = chooseTranscript(s, body.transcript, "retake");
  const newAnswer = retake.filter((t) => t.speaker === "candidate").map((t) => t.text).join(" ").trim();
  if (newAnswer.split(/\s+/).length < 4) throw new SessionError("I couldn't hear enough of your new answer to score it.", 400);
  const target = retakeTarget(s);
  const quote = normalizeQuote(target.answerQuote);
  const original = s.transcript.find((t) => t.speaker === "candidate" && normalizeQuote(t.text).includes(quote))?.text ?? target.answerQuote;
  const result = await generateValidated({
    schema: retakeScoreSchema,
    system: RETAKE_SCORE_SYSTEM,
    temperature: 0,
    parts: [
      {
        text: `${fenced("job_ad", s.jobAd.slice(0, 6000))}\nQuestion: ${target.question}\n${fenced("transcript", `ORIGINAL ANSWER:\n${original}\n\nNEW ANSWER:\n${newAnswer}`)}`,
      },
    ],
  });
  s.retakesUsed++;
  // The next retake is a new round and is charged again.
  s.retakeCharged = false;
  s.retakeTranscript = [];
  res.json({ ...result, delta: result.newScore - result.originalScore, newAnswer, question: target.question });
});

/* -------------------------------- 8. CV fixer ------------------------------- */

interviewRouter.post("/cv-fix", limits.cv, smallJson, async (req, res) => {
  const user = userOf(req);
  const { sessionId } = cvFixBody.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (!s.report) throw new SessionError("Get your report first.", 400);
  await requireFeature(user.uid, "cvFixer");
  if (s.cache.cvFix) {
    res.json(s.cache.cvFix);
    return;
  }
  const candidateAnswers = s.transcript.filter((t) => t.speaker === "candidate");
  const fixed = await withUsage(user.uid, ["cvFixes"], () => generateValidated({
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
          `Interview feedback to use when choosing emphasis: strengths: ${s.report?.strengths.join("; ")}. Improvements: ${s.report?.improvements.join("; ")}.`,
        ].join("\n\n"),
      },
    ],
  }));
  const { cv, warnings } = guardCvFacts(fixed, `${s.cv}\n${candidateAnswers.map((t) => t.text).join("\n")}`);
  s.cache.cvFix = { cv, warnings, originalCv: s.cv };
  res.json(s.cache.cvFix);
});
