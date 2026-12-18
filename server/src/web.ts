import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { env } from "./env.js";

/**
 * Serving the built web app from the API server, so one address (for example the Firebase App
 * Hosting URL) gives both the pages and /api. Same origin means no CORS setup and no API URL
 * baked into the client.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
// server/src (tsx) and server/dist (node) both sit two levels below the repo root.
const CLIENT_DIST = path.resolve(here, "../../client/dist");

export function clientBuildPath(): string | null {
  return fs.existsSync(path.join(CLIENT_DIST, "index.html")) ? CLIENT_DIST : null;
}

/** Hosts the Firebase sign-in popup and its helper iframe are served from. */
function authHosts(): string[] {
  const hosts = new Set<string>();
  if (env.FIREBASE_PROJECT_ID) {
    hosts.add(`https://${env.FIREBASE_PROJECT_ID}.firebaseapp.com`);
    hosts.add(`https://${env.FIREBASE_PROJECT_ID}.web.app`);
  }
  // A custom auth domain set for the client build is allowed too, if it is a plain host name.
  const custom = (process.env.VITE_FIREBASE_AUTH_DOMAIN ?? "").trim();
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(custom)) hosts.add(`https://${custom}`);
  return [...hosts];
}

/**
 * Security headers for every response. The Content Security Policy lists exactly the outside
 * services the app talks to: Firebase Auth, the Gemini Live socket and the Esri map tiles.
 */
export function securityHeaders() {
  const auth = authHosts();
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        // apis.google.com loads the helper for Google sign-in in a popup.
        scriptSrc: ["'self'", "https://apis.google.com"],
        // React and Leaflet set inline style attributes.
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", "data:"],
        imgSrc: ["'self'", "data:", "blob:", "https://server.arcgisonline.com", "https://*.googleusercontent.com"],
        mediaSrc: ["'self'", "data:", "blob:"],
        workerSrc: ["'self'", "blob:"],
        connectSrc: [
          "'self'",
          "data:",
          "blob:",
          "https://identitytoolkit.googleapis.com",
          "https://securetoken.googleapis.com",
          "https://www.googleapis.com",
          "https://apis.google.com",
          "https://generativelanguage.googleapis.com",
          "wss://generativelanguage.googleapis.com",
          ...auth,
        ],
        frameSrc: ["'self'", "https://accounts.google.com", "https://apis.google.com", ...auth],
        // The PayFast checkout is a form post; only allowed while payments are switched on.
        formAction: env.PAYMENTS_ENABLED
          ? ["'self'", "https://www.payfast.co.za", "https://sandbox.payfast.co.za"]
          : ["'self'"],
        // Only behind the host's HTTPS proxy: on http://localhost it would break a local "npm start".
        ...(env.TRUST_PROXY ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    // "same-origin" would cut the Google sign-in popup off from the page that opened it.
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    // Google profile photos and map tiles are cross-origin images.
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  });
}

/** Serves client/dist after the API routes, if a client build is present. */
export function serveClient(app: Express): boolean {
  const dist = clientBuildPath();
  if (!dist) return false;
  const indexHtml = path.join(dist, "index.html");

  app.use(
    express.static(dist, {
      index: false,
      dotfiles: "ignore",
      fallthrough: true,
      setHeaders(res, filePath) {
        // Vite puts a content hash in every file name under /assets, so those never change.
        if (filePath.startsWith(path.join(dist, "assets") + path.sep)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );

  // The app routes with #hash addresses, so every page is index.html. Anything that looks like a
  // file (has an extension) and wasn't found above is a real 404.
  app.get(/^(?!\/api(\/|$)).*/, (req: Request, res: Response, next: NextFunction) => {
    if (path.extname(req.path)) return next();
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexHtml);
  });
  return true;
}

/**
 * The address the browser used. Behind the host's proxy (App Hosting), Host is the proxy's own
 * internal address and X-Forwarded-Host is the public one, so read that when TRUST_PROXY is on.
 * Only the first value counts, which is the one the proxy saw from the browser.
 */
export function publicHost(
  headers: { host?: string; "x-forwarded-host"?: string | string[] },
  trustProxy: boolean = env.TRUST_PROXY,
): string | undefined {
  if (trustProxy) {
    const fwd = headers["x-forwarded-host"];
    const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.host;
}

/**
 * CORS: a browser call from the site's own address is always allowed (the Origin host is the host
 * the request was sent to), plus anything listed in ALLOWED_ORIGIN, e.g. the Vite dev server.
 */
export function isAllowedOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true; // curl and server-to-server calls carry no browser credentials; auth still applies.
  if (env.ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const o = new URL(origin);
    if (!host || o.host !== host.toLowerCase()) return false;
    // Same host: https always, plain http only on this machine.
    return o.protocol === "https:" || ["localhost", "127.0.0.1"].includes(o.hostname);
  } catch {
    return false;
  }
}
