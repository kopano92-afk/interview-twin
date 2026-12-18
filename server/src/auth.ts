import type { NextFunction, Request, Response } from "express";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { env } from "./env.js";

if (getApps().length === 0) {
  initializeApp({
    // With a service account key in the env, use it. Without one (Firebase App Hosting, Cloud Run),
    // use the service account the server runs as, so no private key has to be stored anywhere.
    credential: env.FIREBASE_CLIENT_EMAIL
      ? cert({
          projectId: env.FIREBASE_PROJECT_ID,
          clientEmail: env.FIREBASE_CLIENT_EMAIL,
          privateKey: env.FIREBASE_PRIVATE_KEY,
        })
      : applicationDefault(),
    projectId: env.FIREBASE_PROJECT_ID,
  });
}

export interface AuthedUser {
  uid: string;
  email?: string;
  name?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthedUser;
    }
  }
}

/** Verifies the Firebase ID token in `Authorization: Bearer <token>`. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.get("authorization") ?? "";
  const match = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(header);
  if (!match?.[1]) {
    res.status(401).json({ error: "Please sign in first." });
    return;
  }
  try {
    const decoded = await getAuth().verifyIdToken(match[1]);
    req.user = { uid: decoded.uid, email: decoded.email, name: decoded.name as string | undefined };
    next();
  } catch {
    res.status(401).json({ error: "Your sign-in has expired. Please sign in again." });
  }
}

export function userOf(req: Request): AuthedUser {
  if (!req.user) throw new Error("requireAuth must run before this handler");
  return req.user;
}
