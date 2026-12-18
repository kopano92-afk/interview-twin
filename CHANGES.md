# Changes

## 2026-12-18: ready to host on Firebase App Hosting

One App Hosting backend now runs the whole app: the Express server serves the built React client, so the site and `/api` share one address.

### New files
- `apphosting.yaml`: one instance (`maxInstances: 1`, because interview sessions live in server memory), `minInstances: 0`, 512 MiB; build `npm run build`, start `npm start`; plain settings (`PAYMENTS_ENABLED=false`, `DATA_STORE=firestore`, `TRUST_PROXY=true`, model names); secrets `GEMINI_API_KEY` and `ORG_ADMIN_PASSCODE` referenced by name only, optional ones commented out.
- `firebase.json`: backend `interview-twin` deployed from the repo root; never uploads `.env`, `node_modules`, `client/dist`, `server/dist` or local certificates.
- `.firebaserc`: default project `interview-twin-a9fa4`.
- `server/src/web.ts`: security headers (Content Security Policy listing only the services the app uses, `Cross-Origin-Opener-Policy: same-origin-allow-popups` for the Google sign-in popup, HSTS, `upgrade-insecure-requests` only behind the host's proxy), same-origin CORS check, and serving `client/dist` (hashed `/assets` cached for a year, `index.html` never cached, unknown files 404).

### Changed files
- `server/src/index.ts`: uses `securityHeaders()` from `web.ts` instead of plain `helmet()`; CORS now also allows the site's own `https` address; serves the client after the API routes and logs when it does.
- `server/src/env.ts`: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` are optional. The project ID falls back to `FIREBASE_CONFIG` (set by App Hosting) or `GOOGLE_CLOUD_PROJECT`; setting only one half of a service account key is an error.
- `server/src/auth.ts`: with no service account key, firebase-admin uses the backend's own service account (Application Default Credentials).
- `server/src/roles.ts`: with `DATA_STORE=firestore`, organisation roles live in the Firestore `roles` collection, because a hosted server's disk is wiped when it restarts or sleeps. `DATA_STORE=memory` keeps the old `data/roles.json` file.
- `client/vite.config.ts`: fills any missing `VITE_FIREBASE_*` value from `FIREBASE_WEBAPP_CONFIG`, which App Hosting gives the build.
- `server/scripts/security-check.ts`: 9 new checks for CORS and headers (64 in all).
- `package.json`: `engines.node` is now `20.x || 22.x || 24.x` (the build service picks a version from it). `package-lock.json` updated to match.
- `.env.example`, `README.md` (new section 8, Deploy), `SECURITY.md`: hosting notes.

## 2026-12-18: payments switched off, all rights reserved

### Payments off on the live site
- New server setting `PAYMENTS_ENABLED`, off by default. While it is off:
  - the PayFast notification route (`/api/billing/payfast/itn`) isn't mounted, so it answers 404;
  - `/api/billing/checkout` and `/api/billing/cancel` answer 404;
  - `/api/plans` and `/api/me` report `paymentsEnabled: false`;
  - plan-limit messages explain the limit but leave out "Upgrade" and the Day Pack.
- The app reads that value from the server and hides the Plans link in the top bar, the pricing and payment-return pages, the "See plans" button on the limit banner, the report's upsell card and upsell lines, every "See plans" link, the Upgrade / Change plan button and the Cancel subscription row.
- Free use works as before. Plan limits still apply, and an admin can still set a user's plan on the For companies page.
- All payment code stays. Set `PAYMENTS_ENABLED=true` with the PayFast values to switch payments back on.
- Two new security checks: payments stay off even with PayFast keys set, and limit messages carry no upgrade line while payments are off (55 checks in all).

### Copyright
- No licence file. README now ends with "Copyright (c) 2026 Kopano Kheswa. All rights reserved."
- `package.json` (root, server, client): `"license": "UNLICENSED"` and `"author": "Kopano Kheswa"`.

### Small fixes
- My plan > Progress shows filler words per minute to one decimal place (it showed long numbers like 1.7999999999999998).
- Setup page privacy line no longer says "Paid plans".

See CHANGES-design.md for the redesign.

## Fix: App Hosting build (Dec 18)
- `package.json`: new `build:host` script. App Hosting's builder runs npm with workspaces switched off, so `npm run build -w server` failed with "No workspaces found". `build:host` reinstalls with workspaces on, then builds the server and client by folder (`npm --prefix`). New `start:host` runs `node server/dist/index.js` directly. The local `build`, `start` and `dev` scripts are unchanged.
- `apphosting.yaml`: `buildCommand: npm run build:host` and `runCommand: npm run start:host`.
- Tested by building with `npm_config_workspaces=false` (the same setting App Hosting uses) and starting the server: it serves the app (HTTP 200).

## Fix 2: App Hosting build (Dec 18)
- package.json: build:host no longer uses npm workspaces. App Hosting's builder turns workspaces off, so it now installs server and client on their own (`npm --prefix server ci`, `npm --prefix client ci`), then builds both.
- server/package-lock.json (new): exact versions for the server's own install.
- client/package-lock.json (new): exact versions for the client's own install.
- Why: the server now keeps its runtime packages in server/node_modules, so they stay in place when the builder removes dev packages from the root.

## Fix 3: blank page on App Hosting (Dec 18)
- server/src/index.ts: the origin check now runs on /api only, and reads X-Forwarded-Host when TRUST_PROXY is on. Behind App Hosting's proxy the Host header is the proxy's internal address, so the site's own scripts and styles (sent with an Origin header) were refused with 403 and the page stayed blank. Other sites are still refused on /api.
- server/src/web.ts: new `publicHost()` (the code that reads X-Forwarded-Host), moved here from index.ts so the security checks can test it. Only the first X-Forwarded-Host value counts, and it is ignored when TRUST_PROXY is off.
- server/scripts/security-check.ts: 4 new checks for the proxy case (own address allowed, other site refused, header ignored without TRUST_PROXY, first value only). 68 checks pass.
