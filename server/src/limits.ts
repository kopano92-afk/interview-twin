import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import type { Request } from "express";

const key = (req: Request) => req.user?.uid ?? ipKeyGenerator(req.ip ?? "unknown");

function limiter(windowMinutes: number, limit: number, what: string) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    keyGenerator: key,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: `Too many ${what} requests. Please wait a moment and try again.` },
  });
}

export const limits = {
  research: limiter(5, 6, "research"),
  session: limiter(10, 10, "interview"),
  liveToken: limiter(5, 10, "live session"),
  relevance: limiter(1, 12, "answer check"),
  turn: limiter(1, 20, "answer"),
  report: limiter(10, 6, "report"),
  cv: limiter(10, 5, "CV"),
  location: limiter(10, 4, "location safety"),
  adminLogin: limiter(15, 6, "sign-in"),
  admin: limiter(1, 30, "admin"),
  account: limiter(1, 30, "account"),
  billing: limiter(10, 10, "billing"),
  pro: limiter(10, 20, "coaching"),
  stories: limiter(1, 30, "answer bank"),
  checkin: limiter(10, 10, "check-in"),
};
