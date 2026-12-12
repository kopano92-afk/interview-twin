import { Router, json } from "express";
import { z } from "zod";
import { requireAuth, userOf } from "../auth.js";
import { env } from "../env.js";
import { ai, extractJsonObject, generateValidated } from "../gemini.js";
import { geminiUnavailable } from "../backup.js";
import { DATA_RULE, fenced } from "../prompts.js";
import { getSession, SessionError } from "../sessions.js";
import { limits } from "../limits.js";
import { withUsage } from "../entitlements.js";
import { distanceM, geocode, type GeoPoint } from "../geo.js";

export const locationRouter = Router();
locationRouter.use(requireAuth);

const MAX_REPORTS = 8;
const PIN_RADIUS_M = 25_000;
const SERIOUS = ["kidnapping", "human_trafficking", "fake_job_trap"] as const;

/* -------------------------------- schemas -------------------------------- */

const body = z.object({ sessionId: z.string().max(64) });

const locationFromAdSchema = z.object({
  found: z.boolean(),
  query: z.string().max(200),
  precision: z.enum(["address", "building", "street", "suburb", "city", "none"]),
});

const safetyModelSchema = z.object({
  areaSummary: z.string().max(700),
  crimeLevel: z.enum(["low", "moderate", "high", "unknown"]),
  reports: z
    .array(
      z.object({
        date: z.string().max(40),
        what: z.string().min(1).max(400),
        category: z.enum(["kidnapping", "human_trafficking", "fake_job_trap", "hijacking", "robbery", "assault", "murder", "other"]),
        proximity: z.enum(["same_building", "same_street", "same_area"]),
        place: z.string().max(200),
        sourceDomain: z.string().max(120),
        sourceTitle: z.string().max(200),
      }),
    )
    .max(12),
});

/* -------------------------------- prompts -------------------------------- */

const LOCATION_SYSTEM = `You read a job ad and find where the job or the interview takes place.
Return found=false and precision "none" when the ad gives no place, or says only "remote". Otherwise return the most precise place the ad states (street address, building name with suburb and city, or suburb and city), written as a search query a map service would understand, with the city and "South Africa" if the ad implies South Africa. Never guess an address the ad doesn't give. ${DATA_RULE}`;

const SAFETY_SYSTEM = `You help a job seeker stay safe before going to an interview. Use Google Search to look for NEWS REPORTS and official police statements about crime at or near the place in the <location> tags, especially kidnappings, human trafficking, fake job interviews used to lure people, hijackings and robberies, from roughly the last 3 years.

Rules:
- Include a report ONLY if a search result you actually found describes it. Never invent, merge or generalise reports. If you found nothing specific, return an empty reports list.
- proximity: "same_building" only if the source names that exact building or address; "same_street" only if it names that street; otherwise "same_area".
- place: the most precise place the source gives (address, intersection, landmark with suburb and city), or "" if it gives only a broad area.
- sourceDomain: the website domain of the result you used, e.g. "news24.com". sourceTitle: its headline.
- date: as the source gives it (e.g. "2025-03-14" or "March 2025").
- areaSummary: 2 to 3 factual sentences on what the reports found say about the area. These are reports found online, not official crime statistics, and not a verdict on any employer or building.
- crimeLevel: your reading of the reports found; "unknown" if you found too little.
Reply with ONE JSON object only, no other text, with keys: areaSummary, crimeLevel, reports (each: date, what, category, proximity, place, sourceDomain, sourceTitle). ${DATA_RULE}`;

/* ------------------------------- helpers --------------------------------- */

type Chunk = { uri: string; title: string; domain: string };

function groundingChunks(res: Awaited<ReturnType<typeof ai.models.generateContent>>): Chunk[] {
  const out: Chunk[] = [];
  for (const c of res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
    const uri = c.web?.uri;
    if (!uri || !/^https:\/\//.test(uri)) continue;
    const title = (c.web?.title ?? "").slice(0, 200);
    out.push({ uri, title, domain: (c.web?.domain ?? title).toLowerCase() });
  }
  return out;
}

const bareDomain = (d: string) =>
  d
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0] ?? "";

/** A report is kept only when its source matches a page the search actually returned. */
function matchSource(domain: string, chunks: Chunk[]): Chunk | undefined {
  const d = bareDomain(domain);
  if (!d) return undefined;
  return chunks.find((c) => {
    const cd = bareDomain(c.domain);
    return cd === d || cd.endsWith(`.${d}`) || d.endsWith(`.${cd}`);
  });
}

function recencyWeight(date: string) {
  const year = Number(date.match(/\b(19|20)\d{2}\b/)?.[0]);
  if (!year) return 0.5;
  const age = new Date().getUTCFullYear() - year;
  return age <= 1 ? 1 : age <= 3 ? 0.6 : 0.3;
}

const severityOf = (c: string) => (SERIOUS.includes(c as (typeof SERIOUS)[number]) ? 3 : c === "hijacking" || c === "murder" || c === "assault" ? 2 : 1);

/* -------------------------------- route ---------------------------------- */

locationRouter.post("/location-safety", limits.location, json({ limit: "10kb" }), async (req, res) => {
  const user = userOf(req);
  const { sessionId } = body.parse(req.body);
  const s = getSession(sessionId, user.uid);
  if (s.locationSafety) {
    res.json(s.locationSafety);
    return;
  }
  // Each new location safety check uses one of the plan's safety checks; it is given back if it fails.
  await withUsage(user.uid, ["safetyChecks"], async () => {
  // 1. Where is the job? Read from the ad (works on the backup AI too).
  const loc = await generateValidated({
    schema: locationFromAdSchema,
    system: LOCATION_SYSTEM,
    parts: [{ text: fenced("job_ad", s.jobAd) }],
    temperature: 0,
  });
  if (!loc.found || loc.precision === "none" || loc.query.trim().length < 3) {
    const result = { found: false as const };
    s.locationSafety = result;
    res.json(result);
    return;
  }

  // 2. Put it on the map.
  let point: GeoPoint | null;
  try {
    point = await geocode(loc.query);
  } catch (err) {
    console.warn("[location] geocode failed:", (err as Error).message);
    throw new SessionError("The map service didn't answer. Try again in a minute.", 502);
  }
  if (!point) {
    const result = { found: true as const, query: loc.query, point: null, webChecked: false, reports: [], unpinned: [] };
    res.json(result);
    return;
  }

  // 3. Search for sourced reports near it (needs Gemini with Google Search).
  let webChecked = false;
  let areaSummary = "";
  let crimeLevel: z.infer<typeof safetyModelSchema>["crimeLevel"] = "unknown";
  let kept: (z.infer<typeof safetyModelSchema>["reports"][number] & { sourceUrl: string })[] = [];
  if (env.GEMINI_SEARCH_ENABLED) {
    try {
      const r = await ai.models.generateContent({
        model: env.GEMINI_TEXT_MODEL,
        contents: [{ role: "user", parts: [{ text: `${fenced("location", `${loc.query}\nMap match: ${point.label}`)}\n\nFind reports for this place.` }] }],
        config: { systemInstruction: SAFETY_SYSTEM, tools: [{ googleSearch: {} }], temperature: 0 },
      });
      const parsed = safetyModelSchema.parse(extractJsonObject(r.text ?? ""));
      const chunks = groundingChunks(r);
      webChecked = true;
      areaSummary = parsed.areaSummary;
      crimeLevel = parsed.crimeLevel;
      for (const rep of parsed.reports) {
        const src = matchSource(rep.sourceDomain, chunks);
        if (src) kept.push({ ...rep, sourceTitle: rep.sourceTitle || src.title, sourceUrl: src.uri });
      }
      kept = kept.slice(0, MAX_REPORTS);
      if (kept.length === 0 && crimeLevel !== "unknown" && chunks.length === 0) crimeLevel = "unknown";
    } catch (err) {
      if (!geminiUnavailable(err) && !(err instanceof z.ZodError) && !(err instanceof SyntaxError)) throw err;
      console.warn("[location] safety search unavailable:", (err as Error).message);
    }
  }

  // 4. Pin a report only where its source names a precise place near the job.
  const pinned: object[] = [];
  const unpinned: object[] = [];
  for (const rep of kept) {
    const base = {
      date: rep.date,
      what: rep.what,
      category: rep.category,
      proximity: rep.proximity,
      place: rep.place,
      source: { title: rep.sourceTitle, uri: rep.sourceUrl },
      severity: severityOf(rep.category),
      weight: Math.round(severityOf(rep.category) * recencyWeight(rep.date) * 100) / 100,
    };
    let p: GeoPoint | null = null;
    if (rep.proximity === "same_building") p = point;
    else if (rep.place.trim()) {
      try {
        p = await geocode(rep.place);
      } catch {
        p = null;
      }
    }
    if (p && (p.precise || rep.proximity === "same_building") && distanceM(point, p) <= PIN_RADIUS_M) {
      pinned.push({ ...base, lat: p.lat, lng: p.lng, metres: Math.round(distanceM(point, p)) });
    } else {
      unpinned.push({
        ...base,
        why: rep.place.trim() ? "The source names only a broad area, so it isn't pinned." : "The source gives no exact place, so it isn't pinned.",
      });
    }
  }

  const trapAtAddress = kept.some(
    (r) => SERIOUS.includes(r.category as (typeof SERIOUS)[number]) && (r.proximity === "same_building" || r.proximity === "same_street"),
  );

  const result = {
    found: true as const,
    query: loc.query,
    point: { lat: point.lat, lng: point.lng, label: point.label, precise: point.precise },
    geocoder: point.provider,
    webChecked,
    areaSummary,
    crimeLevel,
    reports: pinned,
    unpinned,
    trapAtAddress,
    checkedAt: new Date().toISOString(),
  };
  s.locationSafety = result;
  res.json(result);
  });
});
