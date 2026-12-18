import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { ZodError } from "zod";
import { ApiError } from "@google/genai";
import { env } from "./env.js";
import { interviewRouter } from "./routes/interview.js";
import { rolesRouter } from "./routes/roles.js";
import { locationRouter } from "./routes/location.js";
import { accountRouter } from "./routes/account.js";
import { billingWebhookRouter } from "./routes/billingWebhook.js";
import { proRouter } from "./routes/pro.js";
import { PlanError } from "./entitlements.js";
import { startCheckinSweeper } from "./alerts.js";
import { SessionError } from "./sessions.js";
import { ModelOutputError } from "./gemini.js";
import { BackupError, backupProviders } from "./backup.js";
import { isAllowedOrigin, publicHost, securityHeaders, serveClient } from "./web.js";

const app = express();
app.disable("x-powered-by");
if (env.TRUST_PROXY) app.set("trust proxy", 1);

app.use(securityHeaders());
// CORS only matters for the API. The site's own files (scripts, styles, fonts) are public and
// are fetched with an Origin header too, so they must not be refused by this check.
app.use(
  "/api",
  cors((req, cb) => {
    const origin = req.headers.origin;
    if (isAllowedOrigin(origin, publicHost(req.headers))) {
      cb(null, { origin: true, methods: ["GET", "POST", "DELETE"], allowedHeaders: ["Content-Type", "Authorization"], maxAge: 600 });
      return;
    }
    cb(new SessionError(`Origin ${origin} is not allowed. Add it to ALLOWED_ORIGIN.`, 403));
  }),
);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, searchEnabled: env.GEMINI_SEARCH_ENABLED,
    backupAi: backupProviders.map((p) => p.name), maxSessionMinutes: env.MAX_SESSION_MINUTES,
    liveVideo: env.LIVE_VIDEO_FPS > 0, liveVideoFps: env.LIVE_VIDEO_FPS });
});

// PayFast posts form data with no browser Origin; it is verified inside the route, not by sign-in.
// Not mounted at all while PAYMENTS_ENABLED is off, so the address answers 404 like any unknown route.
if (env.PAYMENTS_ENABLED) app.use("/api", billingWebhookRouter);
app.use("/api", accountRouter);
app.use("/api", rolesRouter);
app.use("/api", locationRouter);
app.use("/api", interviewRouter);
app.use("/api", proRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found." });
});

// The built web app (client/dist), when present, is served from the same address as the API.
const servingClient = serveClient(app);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({ error: first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid input." });
    return;
  }
  if (err instanceof PlanError) {
    res.status(402).json({ error: err.message, upgrade: true, feature: err.feature ?? null });
    return;
  }
  if (err instanceof SessionError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === "entity.too.large") {
    res.status(413).json({ error: "That upload is too large." });
    return;
  }
  if (e?.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body is not valid JSON." });
    return;
  }
  if (err instanceof BackupError) {
    console.warn("[ai] backup failed:", err.message);
    res.status(err.rateLimited ? 429 : 502).json({ error: err.rateLimited ? err.message : "The AI service is busy right now. Please try again in a minute." });
    return;
  }
  if (err instanceof ModelOutputError) {
    console.warn("[model]", err.message);
    res.status(502).json({ error: "The AI gave an answer we couldn't use. Please try again." });
    return;
  }
  if (err instanceof ApiError) {
    console.error("[gemini]", err.status, err.message);
    const status = err.status === 429 ? 429 : 502;
    res.status(status).json({
      error: status === 429 ? "The Gemini API is rate limiting this key. Wait a minute and try again." : "The Gemini API had a problem. Please try again.",
    });
    return;
  }
  console.error("[server]", err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

app.listen(env.PORT, "0.0.0.0", () => {
  console.log(`[interview-twin] API listening on http://localhost:${env.PORT}`);
  console.log(`[interview-twin] Allowed origins: this site's own address, ${env.ALLOWED_ORIGINS.join(", ")}`);
  if (servingClient) console.log("[interview-twin] Serving the web app from client/dist");
  startCheckinSweeper();
});
