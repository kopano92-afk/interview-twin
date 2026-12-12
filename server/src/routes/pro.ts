import { Router, json } from "express";
import { requireAuth, userOf } from "../auth.js";
import { env } from "../env.js";
import { limits } from "../limits.js";
import { ai, extractJsonObject, generateValidated } from "../gemini.js";
import { geminiUnavailable } from "../backup.js";
import { requireFeature, storyCap, withUsage } from "../entitlements.js";
import { GRACE_MS, emailEnabled } from "../alerts.js";
import { StoreLimitError, store } from "../store.js";
import { getSession, SessionError, type InterviewSession, type SalaryResult } from "../sessions.js";
import {
  COVER_LETTER_SYSTEM,
  DAY_PACK_SYSTEM,
  NEGOTIATION_SCORE_SYSTEM,
  PREDICT_SYSTEM,
  SALARY_SYSTEM,
  STAR_SYSTEM,
  THANK_YOU_SYSTEM,
  briefToText,
  fenced,
  transcriptText,
} from "../prompts.js";
import {
  checkinBody,
  coverLetterSchema,
  dayPackBody,
  dayPackSchema,
  negotiationScoreBody,
  negotiationScoreSchema,
  predictSchema,
  salaryBody,
  salaryModelSchema,
  sessionOnlyBody,
  starSchema,
  storyDraftBody,
  storySaveBody,
  thankYouSchema,
} from "../schemas.js";
import { groundingSources } from "./interview.js";

/**
 * Pro coaching features. Every route checks the plan on the server and uses up the matching
 * allowance before calling the AI (given back if the call fails). Results are cached on the
 * in-memory interview session, so asking twice never costs twice.
 */
export const proRouter = Router();
const smallJson = json({ limit: "50kb" });
proRouter.use(requireAuth);

const candidateLines = (s: InterviewSession) =>
  s.transcript.filter((t) => t.speaker === "candidate").map((t) => t.text).join("\n");

/** Years that the user never mentioned become [ADD: year], so a letter can't invent dates. */
function guardYears(text: string, source: string) {
  const known = new Set(source.match(/\b(19|20)\d{2}\b/g) ?? []);
  return text.replace(/\b(19|20)\d{2}\b/g, (y) => (known.has(y) ? y : "[ADD: year]"));
}

function needReport(s: InterviewSession) {
  if (!s.report) throw new SessionError("Finish the interview and get your report first.", 400);
  return s.report;
}

/* ------------------------------ likely questions ----------------------------- */

proRouter.post("/predict", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const s = getSession(sessionOnlyBody.parse(req.body).sessionId, uid);
  await requireFeature(uid, "predictor");
  s.cache.predict ??= await generateValidated({
    schema: predictSchema,
    system: PREDICT_SYSTEM,
    temperature: 0.4,
    parts: [{ text: [fenced("job_ad", s.jobAd), fenced("company_brief", briefToText(s.companyBrief)), fenced("cv", s.cv)].join("\n\n") }],
  });
  res.json(s.cache.predict);
});

/* ------------------------------ thank-you email ------------------------------ */

proRouter.post("/thank-you", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const s = getSession(sessionOnlyBody.parse(req.body).sessionId, uid);
  await requireFeature(uid, "thankYou");
  const report = needReport(s);
  s.cache.thankYou ??= await generateValidated({
    schema: thankYouSchema,
    system: THANK_YOU_SYSTEM,
    temperature: 0.5,
    parts: [
      {
        text: [
          fenced("job_ad", s.jobAd.slice(0, 6000)),
          fenced("company_brief", briefToText(s.companyBrief)),
          `Strengths the candidate showed: ${report.strengths.join("; ")}`,
        ].join("\n\n"),
      },
    ],
  });
  res.json(s.cache.thankYou);
});

/* -------------------------------- cover letter ------------------------------- */

proRouter.post("/cover-letter", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const s = getSession(sessionOnlyBody.parse(req.body).sessionId, uid);
  await requireFeature(uid, "coverLetter");
  needReport(s);
  if (!s.cache.coverLetter) {
    const source = `${s.cv}\n${candidateLines(s)}\n${s.jobAd}`;
    const letter = await withUsage(uid, ["coverLetters"], () =>
      generateValidated({
        schema: coverLetterSchema,
        system: COVER_LETTER_SYSTEM,
        temperature: 0.4,
        parts: [
          {
            text: [
              fenced("job_ad", s.jobAd),
              fenced("company_brief", briefToText(s.companyBrief)),
              fenced("cv", s.cv),
              fenced("transcript", candidateLines(s)),
            ].join("\n\n"),
          },
        ],
      }),
    );
    s.cache.coverLetter = { ...letter, paragraphs: letter.paragraphs.map((p) => guardYears(p, source)) };
  }
  res.json(s.cache.coverLetter);
});

/* --------------------------------- answer bank -------------------------------- */

proRouter.post("/stories/draft", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const body = storyDraftBody.parse(req.body);
  const s = getSession(body.sessionId, uid);
  await requireFeature(uid, "answerBank");
  const report = needReport(s);
  const answer = report.answers[body.answerIndex];
  if (!answer) throw new SessionError("That answer isn't in your report.", 400);
  const source = `${s.cv}\n${candidateLines(s)}`;
  const draft = await withUsage(uid, ["starDrafts"], () =>
    generateValidated({
      schema: starSchema,
      system: STAR_SYSTEM,
      temperature: 0.3,
      parts: [
        {
          text: [
            `Question: ${answer.question}`,
            fenced("answer", answer.answerQuote),
            fenced("transcript", candidateLines(s)),
            fenced("cv", s.cv),
          ].join("\n\n"),
        },
      ],
    }),
  );
  const g = (t: string) => guardYears(t, source);
  res.json({ ...draft, situation: g(draft.situation), task: g(draft.task), action: g(draft.action), result: g(draft.result) });
});

/** Listing and deleting always work, so stories stay reachable after a downgrade. */
proRouter.get("/stories", limits.stories, async (req, res) => {
  res.json({ stories: await store().listStories(userOf(req).uid) });
});

proRouter.post("/stories", limits.stories, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  await requireFeature(uid, "answerBank");
  const body = storySaveBody.parse(req.body);
  const cap = await storyCap(uid);
  try {
    res.status(201).json({ story: await store().saveStory(uid, body, cap) });
  } catch (err) {
    if (err instanceof StoreLimitError) {
      throw new SessionError(`Your answer bank is full (${cap} stories). Delete one to add another.`, 409);
    }
    throw err;
  }
});

proRouter.delete("/stories/:id", limits.stories, async (req, res) => {
  const id = String(req.params.id);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) throw new SessionError("Bad story id.", 400);
  const ok = await store().deleteStory(userOf(req).uid, id);
  res.status(ok ? 204 : 404).end();
});

/* -------------------------------- salary coach -------------------------------- */

async function salaryWithSearch(s: InterviewSession, city: string, years: number | undefined): Promise<SalaryResult> {
  const facts = [
    fenced("job_ad", s.jobAd.slice(0, 8000)),
    fenced("cv", s.cv.slice(0, 4000)),
    city ? `City: ${city}` : "City: as stated in the job ad, or South Africa in general.",
    years !== undefined ? `Years of relevant experience (the candidate says): ${years}` : "Work out the experience level from the CV.",
  ].join("\n\n");
  const res = await ai.models.generateContent({
    model: env.GEMINI_TEXT_MODEL,
    contents: [{ role: "user", parts: [{ text: facts }] }],
    config: { systemInstruction: SALARY_SYSTEM, tools: [{ googleSearch: {} }], temperature: 0.1 },
  });
  const parsed = salaryModelSchema.parse(extractJsonObject(res.text ?? ""));
  const sources = groundingSources(res);
  // No sources means no figures: an unsourced salary range is a guess, and guesses cost people money.
  const ordered = parsed.low > 0 && parsed.low <= parsed.mid && parsed.mid <= parsed.high;
  const found = parsed.found && sources.length > 0 && ordered;
  return {
    found,
    roleMatched: parsed.roleMatched,
    period: parsed.period,
    low: found ? Math.round(parsed.low) : 0,
    mid: found ? Math.round(parsed.mid) : 0,
    high: found ? Math.round(parsed.high) : 0,
    askFor: found ? Math.round(Math.min(parsed.high, Math.max(parsed.low, parsed.askFor))) : 0,
    notes: parsed.notes,
    scripts: parsed.scripts,
    sources,
  };
}

proRouter.post("/salary", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const body = salaryBody.parse(req.body);
  const s = getSession(body.sessionId, uid);
  await requireFeature(uid, "salaryCoach");
  if (!s.cache.salary) {
    if (!env.GEMINI_SEARCH_ENABLED) throw new SessionError("The salary coach needs web search, which is switched off (GEMINI_SEARCH_ENABLED=false).", 400);
    try {
      s.cache.salary = await withUsage(uid, ["salaryLookups"], () => salaryWithSearch(s, body.city, body.yearsExperience));
    } catch (err) {
      // The backup models can't search the web, and salary figures must come from sources.
      if (geminiUnavailable(err)) throw new SessionError("The salary search isn't available right now. Please try again later.", 503);
      throw err;
    }
  }
  res.json(s.cache.salary);
});

proRouter.post("/negotiation/score", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const body = negotiationScoreBody.parse(req.body);
  const s = getSession(body.sessionId, uid);
  if (!s.negotiationCharged) throw new SessionError("Start a negotiation round first.", 400);
  const server = s.negotiationTranscript ?? [];
  const turns = server.length > 0 ? server : (body.transcript ?? []);
  if (turns.filter((t) => t.speaker === "candidate").length < 1) throw new SessionError("I couldn't hear enough of the negotiation to score it.", 400);
  const sal = s.cache.salary;
  const result = await generateValidated({
    schema: negotiationScoreSchema,
    system: NEGOTIATION_SCORE_SYSTEM,
    temperature: 0,
    parts: [
      {
        text: [
          sal?.found ? `Market range: R${sal.low} to R${sal.high} per ${sal.period}.` : "No market range was found.",
          fenced("transcript", transcriptText(turns)),
        ].join("\n\n"),
      },
    ],
  });
  // The next negotiation round is new and is charged again.
  s.negotiationCharged = false;
  s.negotiationTranscript = [];
  res.json(result);
});

/* ------------------------------ interview-day pack ----------------------------- */

proRouter.post("/day-pack", limits.pro, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const body = dayPackBody.parse(req.body);
  const s = getSession(body.sessionId, uid);
  await requireFeature(uid, "dayPack");
  const report = needReport(s);
  if (!s.cache.dayPack) {
    const pack = await withUsage(uid, ["dayPacks"], () =>
      generateValidated({
        schema: dayPackSchema,
        system: DAY_PACK_SYSTEM,
        temperature: 0.3,
        parts: [
          {
            text: [
              fenced("job_ad", s.jobAd.slice(0, 8000)),
              fenced("company_brief", briefToText(s.companyBrief)),
              fenced("cv", s.cv),
              fenced("transcript", candidateLines(s)),
              `From the practice report. Improvements: ${report.improvements.join("; ")}. Strengths: ${report.strengths.join("; ")}.`,
            ].join("\n\n"),
          },
        ],
      }),
    );
    s.cache.dayPack = pack;
  }
  const place = body.interviewPlace.trim();
  res.json({
    ...(s.cache.dayPack as object),
    // A plain Google Maps directions link the user opens themselves; nothing is sent to Google from here.
    directionsUrl: place ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}` : null,
    interviewAt: body.interviewAt ?? null,
  });
});

/* ------------------------------- safety check-ins ------------------------------ */

const MAX_ACTIVE_CHECKINS = 2;

proRouter.get("/checkins", limits.checkin, async (req, res) => {
  const list = await store().listCheckins(userOf(req).uid);
  res.json({ checkins: list.map(publicCheckin), emailAlerts: emailEnabled() });
});

proRouter.post("/checkins", limits.checkin, smallJson, async (req, res) => {
  const { uid } = userOf(req);
  const body = checkinBody.parse(req.body);
  if (!emailEnabled()) {
    throw new SessionError("Check-in alerts aren't switched on for this app (no email service is set up), so nobody would be told. Share your plans with your contact directly instead.", 503);
  }
  const now = Date.now();
  if (body.expectedOutAt < now + 5 * 60_000) throw new SessionError("Set the time you expect to be out for at least 5 minutes from now.", 400);
  if (body.startsAt > now + 30 * 24 * 60 * 60_000) throw new SessionError("Set up a check-in at most 30 days before the interview.", 400);
  const active = (await store().listCheckins(uid)).filter((c) => c.status === "active");
  if (active.length >= MAX_ACTIVE_CHECKINS) throw new SessionError(`You can have ${MAX_ACTIVE_CHECKINS} check-ins at a time. Mark one safe first.`, 409);
  const checkin = await withUsage(uid, ["checkins"], () =>
    store().createCheckin({
      uid,
      userName: body.userName,
      contactName: body.contactName,
      contactEmail: body.contactEmail,
      place: body.place,
      startsAt: body.startsAt,
      expectedOutAt: body.expectedOutAt,
      alertAt: body.expectedOutAt + GRACE_MS,
      status: "active",
      purgeAt: null,
      createdAt: now,
    }),
  );
  res.status(201).json({ checkin: publicCheckin(checkin), emailAlerts: emailEnabled() });
});

proRouter.post("/checkins/:id/safe", limits.checkin, async (req, res) => {
  await removeCheckin(userOf(req).uid, String(req.params.id));
  res.status(204).end();
});

proRouter.delete("/checkins/:id", limits.checkin, async (req, res) => {
  await removeCheckin(userOf(req).uid, String(req.params.id));
  res.status(204).end();
});

async function removeCheckin(uid: string, id: string) {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) throw new SessionError("Bad check-in id.", 400);
  const c = await store().getCheckin(id);
  if (!c || c.uid !== uid) throw new SessionError("That check-in doesn't exist.", 404);
  await store().deleteCheckin(id);
}

function publicCheckin(c: { id: string; contactName: string; contactEmail: string; place: string; startsAt: number; expectedOutAt: number; alertAt: number | null; status: string }) {
  return { id: c.id, contactName: c.contactName, contactEmail: c.contactEmail, place: c.place, startsAt: c.startsAt, expectedOutAt: c.expectedOutAt, alertAt: c.alertAt, status: c.status };
}
