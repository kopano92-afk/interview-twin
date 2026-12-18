# Interview Twin

A live AI interview panel. Paste a job ad and your CV, and three interviewers question you out loud over voice and camera:

- **Thandi** (HR): motivation, culture fit, salary expectations
- **Sipho** (Tech Lead): skills and problem solving from the job ad
- **The CEO**: big-picture and pressure questions

They interrupt politely when an answer runs past 60 seconds or drifts off-topic, push back on vague answers, and ask about the actual company, because the server researches it with Google Search first. Afterwards you get a scored report, your weakest answer quoted back with a better version in your own words, a 2-minute live retake of that question with the score change, and a CV rewritten for the job using only your own facts.

Also included:

- **Job scam check**: every pasted ad is checked for common fake-job signs (fees, requests for ID or bank details, WhatsApp-only contact, pay far above market, a company that can't be verified). The result is shown as a risk signal before the interview.
- **For companies**: an organisation creates a role with its own questions and must-ask flags. Candidates pick the role, and the panel asks the must-ask questions first.
- **Animated faces**: each panelist is an SVG face that blinks and moves its mouth with the real volume of the AI's voice (Web Audio `AnalyserNode`).

- **Plans and payments**: Free (3-minute taster), Starter R29, Pro R59 and Max R149 a month, plus a once-off R25 Interview Day Pack. Limits are counted per user per month in Firestore on the server, and PayFast takes payments in rand. Payments are **switched off by default** (`PAYMENTS_ENABLED=false`): the live site shows no pricing or upgrade prompts and everyone uses the Free plan. See [Plans, payments and Pro features](#plans-payments-and-pro-features).
- **Pro features**: every answer scored, a stronger version of each answer, retake any question, progress chart, likely-question predictor, thank-you email, filler words and pace with timestamps, body language coaching, friendly / tough / stress and industry panels, answer bank of STAR stories, cover letters, salary coach with a negotiation round against the CEO, and an interview-day pack with a safety check-in.

Built with React + Vite + TypeScript, Node + Express + TypeScript, Firebase Authentication and Google Gemini (`@google/genai`) only.

I built Interview Twin with the help of AI coding assistants. I direct the work, review every change and am responsible for the code.

---

## 1. What you need

- Node.js 20.11 or newer (`node -v`)
- A Google account for Google AI Studio (Gemini key) and Firebase
- For the iPhone: the iPhone and the computer on the same Wi-Fi

## 2. Keys checklist

Everything goes in **one file: `.env` at the repo root** (next to this README). Make it by copying the example:

```bash
cp .env.example .env
```

The server reads all of it. The browser only ever receives the `VITE_*` values, which are public Firebase identifiers, not secrets. The server checks the file when it starts and prints exactly which values are missing and where to get them.

| # | Variable | Side | Where to get it |
|---|----------|------|-----------------|
| 1 | `GEMINI_API_KEY` | server | [Google AI Studio](https://aistudio.google.com/apikey) > **Create API key** > pick or create a Google Cloud project > copy the key. |
| 2 | `GEMINI_LIVE_MODEL` | server | Pre-filled with `gemini-3.1-flash-live-preview`. Check the [models page](https://ai.google.dev/gemini-api/docs/models) for the current Live API model. |
| 3 | `GEMINI_TEXT_MODEL` | server | Pre-filled with `gemini-3.5-flash` (research, scam check, report, CV fixer). |
| 4 | `GEMINI_TTS_MODEL` | server | Pre-filled with `gemini-2.5-flash-preview-tts` (turn-based fallback voices). |
| 5 | `GEMINI_LIVE_API_VERSION` | server | Leave as `v1alpha` (the SDK supports ephemeral tokens there). |
| 6 | `GEMINI_SEARCH_ENABLED` | server | `true` to use Google Search grounding for company research and the scam check. |
| 7 | `PORT` | server | `8787` |
| 8 | `ALLOWED_ORIGIN` | server | `http://localhost:5173`. The HTTPS script adds your phone address automatically. |
| 9 | `MAX_SESSION_MINUTES` | server | `15`. Live tokens expire after this. |
| 10 | `ORG_ADMIN_PASSCODE` | server | Make up a passcode (8+ characters) for the For companies page. |
| 11 | `TRUST_PROXY` | server | `false` locally. `true` only behind a reverse proxy. |
| 12 | `FIREBASE_PROJECT_ID` | server | Firebase service account JSON, `project_id` (steps below). |
| 13 | `FIREBASE_CLIENT_EMAIL` | server | Same JSON, `client_email`. |
| 14 | `FIREBASE_PRIVATE_KEY` | server | Same JSON, `private_key`. Paste it inside double quotes, keeping the `\n` parts. |
| 15 | `VITE_FIREBASE_API_KEY` | browser | Firebase web app config, `apiKey` (steps below). |
| 16 | `VITE_FIREBASE_AUTH_DOMAIN` | browser | Same config, `authDomain`. |
| 17 | `VITE_FIREBASE_PROJECT_ID` | browser | Same config, `projectId`. |
| 18 | `VITE_FIREBASE_APP_ID` | browser | Same config, `appId`. |
| 19 | `VITE_API_BASE_URL` | browser | Leave **empty**. The app then calls `/api` on its own address and Vite forwards it to the server, which is what makes the iPhone work. Set it only if you host the API elsewhere over HTTPS. |
| 20 | `OPENROUTER_API_KEY` | server | Optional backup. [OpenRouter keys page](https://openrouter.ai/keys) > **Create key**. No card needed for `:free` models. |
| 21 | `OPENROUTER_MODEL` | server | Pre-filled with a free model. Swap in any model ending in `:free` from [openrouter.ai/models](https://openrouter.ai/models) (filter by price: Free). Up to 3, comma-separated. |
| 22 | `OPENROUTER_DAILY_LIMIT` | server | `45`. Keeps the server under OpenRouter's free 50 requests a day. Raise it to 950 if you buy 10 credits. |
| 23 | `BACKUP_AI_BASE_URL` | server | Optional second backup, any OpenAI-compatible service. For Groq: `https://api.groq.com/openai/v1`. |
| 24 | `BACKUP_AI_API_KEY` | server | For Groq: [console.groq.com/keys](https://console.groq.com/keys) > **Create API Key**. |
| 25 | `BACKUP_AI_MODEL` | server | For Groq: `llama-3.3-70b-versatile`. |
| 26 | `BACKUP_AI_TRANSCRIBE_MODEL` | server | For Groq: `whisper-large-v3-turbo`. Lets turn-by-turn mode hear spoken answers when Gemini is down. |
| 27 | `GOOGLE_MAPS_API_KEY` | server | Optional. Finds the job's address more accurately than the free OpenStreetMap search. Steps below. |
| 28 | `TTS_VOICE_THANDI`, `TTS_VOICE_SIPHO`, `TTS_VOICE_CEO` | server | Optional. Pre-filled with `Kore`, `Puck` and `Charon`: each panelist's voice in turn-by-turn mode. Any Gemini prebuilt voice name works (e.g. `Zephyr`, `Fenrir`, `Leda`, `Orus`, `Aoede`). No extra cost. |
| 29 | `LIVE_VOICE` | server | Optional. Pre-filled with `Charon`: the one voice used for the whole live interview. |
| 30 | `DATA_STORE` | server | `firestore` (plans, counts, scores, stories, check-ins in Cloud Firestore). `memory` only for a quick test: it resets on restart. Steps below. |
| 31 | `LIVE_VIDEO_FPS` | server | `0` (audio only to the Live panel, which keeps Live costs down). Up to `1`. The report still uses 12 still frames for eye contact. |
| 32 | `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE` | server | Only used when `PAYMENTS_ENABLED=true`. PayFast > **Settings** > **Developer settings**. Use the [sandbox](https://sandbox.payfast.co.za) first. Empty = the pricing page shows plans but can't take payments. Steps below. |
| 33 | `PAYFAST_SANDBOX` | server | `true` for the sandbox, `false` for real payments. |
| 34 | `PAYFAST_VERIFY_SOURCE_IP` | server | `true`. Checks notifications come from PayFast's servers. Behind a proxy also set `TRUST_PROXY=true`. |
| 35 | `PUBLIC_APP_URL`, `PUBLIC_API_URL` | server | The public `https` addresses of the app and the API. PayFast sends people back to the app and posts payment notifications to the API. |
| 36 | `PAYMENTS_ENABLED` | server | `false` (default): no Plans page, no "See plans" links or upgrade lines, and `/api/billing/*` answers 404. `true` turns payments back on (with the PayFast values above). |
| 37 | `RESEND_API_KEY`, `ALERT_FROM_EMAIL` | server | Optional. Emails a trusted contact when a safety check-in is missed. Without them the app offers a WhatsApp message instead. [resend.com](https://resend.com) > **API Keys**, and verify your sending domain. |

### Firestore (console clicks)

1. Firebase console > your project > **Build > Firestore Database > Create database**. Pick **production mode** and a location (choose `africa-south1` (Johannesburg) if it's listed).
2. **Firestore > Rules**: replace the rules with the contents of [`firestore.rules`](firestore.rules) > **Publish**. They block every browser read and write; only the server (firebase-admin) uses Firestore.
3. Nothing else: the service account from the Firebase steps below already has access.

### PayFast (console clicks, sandbox first)

Payments are off until you set `PAYMENTS_ENABLED=true`. The steps below are for when you switch them on.

1. Make a sandbox account at [sandbox.payfast.co.za](https://sandbox.payfast.co.za). Open **Settings > Developer settings**, copy the **Merchant ID** and **Merchant Key**, and set a **Salt Passphrase** (subscriptions need one). Put the three into `PAYFAST_*` and keep `PAYFAST_SANDBOX=true`.
2. PayFast must reach your API over the internet for payment notifications. Locally, run a tunnel to port 8787 (for example `cloudflared tunnel --url http://localhost:8787`) and put its `https` address in `PUBLIC_API_URL`. Set `PUBLIC_APP_URL` to the address you open the app on.
3. Restart the server, open **Plans**, pick a plan and pay with the sandbox's test wallet. The plan switches on when PayFast's notification arrives (the return page waits for it).
4. For real payments: open a PayFast merchant account (that's yours to do: it needs your ID and bank details), enable **Subscriptions** under **Settings > Integration** if PayFast asks, copy the live ID, key and passphrase, and set `PAYFAST_SANDBOX=false`.

### Setting a plan by hand (testing)

Open **For companies**, enter the `ORG_ADMIN_PASSCODE`, and use **Set a user's plan (testing)** at the bottom: type the person's email (they must have signed in once), pick a plan and the number of days. The plan lasts the number of days given and doesn't renew. Pick **Free** to take it away.

### Google Maps key (optional, console clicks)

Without this key the app uses OpenStreetMap's free search (Nominatim, 1 request a second, cached for a day). With it, addresses in South Africa are found more reliably.

1. Open the [Google Cloud console](https://console.cloud.google.com/) and pick the same project as your Gemini key.
2. **APIs & Services** > **Library** > search **Geocoding API** > **Enable**.
3. **APIs & Services** > **Credentials** > **Create credentials** > **API key**. Copy it into `GOOGLE_MAPS_API_KEY`.
4. Click the new key > **API restrictions** > **Restrict key** > tick **Geocoding API** > **Save**. Leave **Application restrictions** as None, because the server calls it, never the browser.
5. Google Maps Platform needs a billing account, but Geocoding is an "Essentials" API with 10,000 free requests a month ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing-categories)). Each interview uses 1 to 9.

### Firebase setup (console clicks)

1. Go to [console.firebase.google.com](https://console.firebase.google.com) > **Create a project** (Google Analytics is not needed).
2. **Build > Authentication > Get started**. Under **Sign-in method**, enable **Google** (pick a support email > Save) and **Email/Password** (> Save).
3. **Authentication > Settings > Authorized domains > Add domain**: add your computer's local network IP, for example `192.168.1.23` (the HTTPS script prints it). `localhost` is already there. Without this, sign-in from the phone fails with "unauthorized domain".
4. **Project settings** (gear icon) **> General > Your apps > Web (`</>`)**: give it a nickname > **Register app**. Copy `apiKey`, `authDomain`, `projectId` and `appId` from the config into the four `VITE_FIREBASE_*` lines.
5. **Project settings > Service accounts > Generate new private key > Generate key**. A JSON file downloads. Copy `project_id`, `client_email` and `private_key` into the three `FIREBASE_*` lines. Keep that JSON file private and out of the repo.

## 3. Run it

```bash
npm install
npm run dev
```

- App: http://localhost:5173
- API: http://localhost:8787 (health check: http://localhost:8787/api/health)

`npm run dev` starts both apps. `npm run build` builds both, `npm start` runs the built server.

## 4. Open it on your iPhone

Camera and microphone need HTTPS on iPhone, so use:

```bash
npm run dev:https
```

It serves the app over HTTPS on your network (certificates from `vite-plugin-mkcert`), allows that address on the server, and prints the address to open, like `https://192.168.1.23:5173`.

1. Put the phone on the same Wi-Fi as the computer.
2. Add that IP to Firebase **Authorized domains** (step 3 above) if you haven't.
3. Open the printed `https://` address in Safari. The first time, Safari says the connection isn't private because the certificate is local. Tap **Show Details > visit this website > Visit Website**.
   - For a warning-free setup, AirDrop the mkcert root certificate (`rootCA.pem` in `~/Library/Application Support/mkcert` on a Mac, `%LOCALAPPDATA%\mkcert` on Windows, `~/.local/share/mkcert` on Linux) to the phone, install it in **Settings > General > VPN & Device Management**, then turn it on in **Settings > General > About > Certificate Trust Settings**.
4. Sign in, set up the interview and tap **Allow camera and microphone**. That tap also unlocks audio playback in Safari.
5. Headphones help. Without them, the app holds back the mic while the panel talks so the speaker doesn't echo into the interview.

## 5. Two-minute demo script

1. **(0:00) Sign in** with Google.
2. **(0:10) Paste a job ad** for a real company (for example a graduate developer role at a well-known South African company) and paste a CV, or upload a PDF CV. It is read in the browser, never uploaded as a file.
3. **(0:20) Tap Brief the panel.** Show the job scam check (try an ad that asks for an R500 "registration fee" to see a high-risk warning) and the company brief with its source links.
4. **(0:35) Meet the panel > Allow camera and microphone.** Thandi welcomes you and introduces Sipho and the CEO. Point out the face of whoever is talking lighting up and the mouth moving with the voice.
5. **(0:50) Get interrupted.** On Sipho's question, keep talking past a minute (or drift onto your weekend plans). The bar under your video turns red, and Sipho cuts in politely.
6. **(1:15) End interview.** The report shows the overall score, clarity, relevance, confidence and eye contact, your weakest answer quoted from the transcript, why it was weak and a better answer in your own words.
7. **(1:35) Retry this question.** Answer again in the 2-minute retake and show the before and after scores.
8. **(1:50) Fix my CV for this job.** Show the side-by-side, the explained changes, the orange "[ADD: ...]" notes where facts are missing, and **Download PDF**.

For companies: open **For companies**, enter the `ORG_ADMIN_PASSCODE`, create a role with a must-ask question, then pick that role on the setup screen. The panel asks that question first.

## 6. How it works

```
browser (React)                                server (Express)                    Google
───────────────                                ────────────────                    ──────
Firebase sign-in ─────── ID token ───────────▶ verifyIdToken (firebase-admin)
paste ad + CV  ────────── /api/sessions ─────▶ scam check + company research ───▶ Gemini + Google Search
                                               (kept in memory, per user)
"Allow" tap ─── /api/live-token ─────────────▶ authTokens.create (1 use, expires) ▶ Gemini
           ◀──────────── ephemeral token ─────
mic 16 kHz PCM (+ JPEG if LIVE_VIDEO_FPS>0) ═ WebSocket (ephemeral token) ═════════════════▶ Gemini Live API
panel audio 24 kHz ◀════════════════════════════════════════════════════════════
  └▶ AnalyserNode ▶ face mouths
transcript + 12 frames ── /api/report ───────▶ text model, strict JSON, zod check ▶ Gemini
retake transcript ─────── /api/retake/score ─▶ before/after scores
                ───────── /api/cv-fix ───────▶ CV rewrite + server fact check
```

- **Live interview**: the browser connects to the Gemini Live API directly with a single-use ephemeral token made by the server, so the real key never reaches the browser. The token locks the model and the full panel configuration. The model calls a `set_speaker` function before each panelist speaks, which drives the highlighted face, and `end_interview` when it's done. Session resumption and context window compression keep the ~10-minute audio + video session going, with automatic reconnects.
- **A panel that listens**: only one panelist speaks at a time. In live mode a single model voices the whole panel, so two people can't talk over each other; in turn-by-turn mode each line is played to the end before the next. Every second or third question a panelist refers back to a colleague's question or your earlier answer ("Building on what Thandi asked about your last role..."), and a short handover line marks each change of speaker. They may only refer to things actually said in the interview.
- **Interruptions**: the browser times each answer. At 60 seconds it tells the model to cut in. Every 20 seconds of a long answer, `/api/relevance` checks whether it has drifted off the question and, if so, the panelist steers back.
- **Fallback**: if the Live API can't connect or drops, the app switches to turn-by-turn mode. It records each answer as a WAV file in the browser, the server transcribes it and picks the next line with the text model, then speaks it with Gemini TTS (each panelist has their own voice in this mode, set by `TTS_VOICE_*`). If Gemini TTS is unavailable, the browser's own speech gives each panelist a different voice where the device has more than one, plus a different pitch and pace so they still sound different on devices with only one voice).
- **Report**: strict JSON from the text model, validated with zod. The weakest-answer quote must appear word for word in your transcript, or the model is asked again.
- **CV fixer**: the model may only use your CV and your interview answers. A server-side check then replaces any employer, institution or year that isn't in your CV or answers with an `[ADD: ...]` note. The PDF is built in the browser with jsPDF and shrinks its type until it fits one A4 page.
- **Scam check**: each red flag must quote the ad word for word, or it is dropped. It never calls a named real company a scam; at most it says an ad doesn't match the company's official channels, when a search result shows that.

### Plans, payments and Pro features

| | Free | Starter | Pro | Max | Interview Day Pack |
|---|---|---|---|---|---|
| Price | R0 | R29/month | R59/month | R149/month | R25 once, 30 days |
| Interviews | 1 Live taster, 3 min | 3 × 10 min, standard voice | 6 × 8 min, 1 Live | 12 × 10 min, 3 Live | 1 Live, 10 min |
| Retakes | none | 2, weakest answer | 4, any answer | 10, any answer | 1 |
| Report | score and one tip | every answer scored, delivery stats | + stronger version of every answer, body language | same as Pro | same as Pro |
| CV fixes / cover letters | none | 2 / none | 4 / 4 | 8 / 8 | 1 / 1 |
| Salary coach | no | no | 2 lookups, 2 negotiations | 5 / 5 | no |
| Interview-day pack / check-ins | no | no | 2 / 4 | 4 / 8 | 1 / 1 |
| Location safety checks | 5 | 6 | 6 | 20 | 3 |

- **Enforced on the server**: every metered action (`/sessions`, retakes, CV fix, cover letter, STAR draft, salary, negotiation, day pack, check-in, location check) takes one unit from `users/{uid}/usage/{YYYY-MM}` in a Firestore transaction before any AI call, and gives it back if the call fails. Months follow South African time. A plan limit answers `402` with `upgrade: true`, and the app shows an upgrade banner. The browser can't set its plan, minutes or limits.
- **Free taster**: the panel gets a 3-minute limit, asks about 3 questions, then closes politely ("our free practice round is over"). The server stops answering a few seconds after time is up, and Live tokens expire at the plan's minutes + 1.
- **Live vs standard voice**: Live (real-time Gemini Live) costs most, so plans count Live interviews separately. Standard is the turn-by-turn panel. `auto` uses Live when the plan has one left.
- **Payments switch**: `PAYMENTS_ENABLED` (default `false`) is the one switch. Off, the server doesn't mount the PayFast notification route, `/api/billing/checkout` and `/api/billing/cancel` answer 404, `/api/plans` and `/api/me` report `paymentsEnabled: false`, and plan-limit messages leave out the upgrade line. The app reads that value and hides the Plans link, the pricing page, the upgrade banner's button, the report's upsell card and every "See plans" link. Plan limits still apply, so free use works as before. All the payment code stays, so turning the switch on brings it back.
- **PayFast**: the server builds and signs the checkout form (MD5 with the passphrase), the browser posts it to PayFast, and PayFast's notification (`/api/billing/payfast/itn`) sets the plan only after the signature, merchant ID, amount, source address and PayFast's own validate call all pass. Each notification is applied once. Cancelling calls PayFast's subscriptions API; the plan lasts to the end of the paid month.
- **Stored per user** (Firestore): plan, monthly counts, pending checkouts, interview scores (no transcript), saved STAR stories and active check-ins. **Delete my data** on the My plan page removes scores, stories and check-ins.
- **Safety check-in**: tell the app where the interview is and when you'll be out. If you don't tap **I'm safe** within 30 minutes of that time, your trusted contact gets one email with the place and times (and SAPS 10111 / 112). The check-in, with the contact's email, is deleted 24 hours later.

### Location safety map

After the brief, the app finds where the job or interview is from the ad and shows:

- **Satellite map** (Esri World Imagery tiles, no key needed) with the job pinned and two geofences: 500 m and 2 km. A fence turns red (500 m) or amber (2 km) when sourced reports fall inside it.
- **Heat map** of incidents (kidnappings, trafficking, fake job traps, hijackings, robberies) that Gemini found in news reports with Google Search. Heat is weighted by how serious and how recent each report is. Tap a pin for the report and its source.
- **Only sourced reports.** A report is kept only if its source is one of the pages the search actually returned. It is pinned only when the source names a street, address or building within 25 km; otherwise it is listed without a pin, with the reason. The page says "Based on N reports found online", not official crime statistics.
- **Scam link.** If reports tie the same building or street to kidnappings, trafficking or fake job interviews, the scam banner turns to high risk.
- **Tips and emergency numbers**: 10111 (police) and 112 (from any mobile).

The Esri tiles are a public basemap service that Esri may change. For a production app, move to an ArcGIS or Google Maps Tiles key.

### When Gemini runs out of credits

The server switches to the backup AI by itself when Gemini answers with a quota, rate-limit or outage error. Order: Gemini, then OpenRouter, then the second backup.

- **Live mode** needs Gemini, so the room drops to turn-by-turn mode.
- **Voices**: if Gemini speech is out too, the browser's own voice reads the panel's lines. The status line shows "(backup AI · browser voice)" when this happens.
- **Spoken answers** in turn mode need `BACKUP_AI_TRANSCRIBE_MODEL` (for example Groq Whisper) while Gemini is down.
- **Company research and scam check** have no web search on the backup, so the brief says "Not checked on the web" and shows no sources.
- **Report**: the backup can't see camera frames, so eye contact is set to 50 and the report says it wasn't checked.
- **Free limits**: OpenRouter's free models allow 50 requests a day (1,000 after buying 10 credits). One interview in turn mode uses about 12 to 15 requests, so keep `OPENROUTER_DAILY_LIMIT` in mind before the demo. `GET /api/health` lists which backups are switched on.

### Security and privacy

- Gemini key and Firebase service account only on the server. Every API call needs a valid Firebase ID token.
- Live tokens: one use, expire after the plan's interview minutes + 1 (never more than `MAX_SESSION_MINUTES`), must start within 60 seconds, at most 12 per interview.
- CORS locked to `ALLOWED_ORIGIN`. Rate limits per user on every AI endpoint and on the passcode check. Helmet headers.
- Job ad and CV capped at 20,000 characters; PDFs at 5 MB and 10 pages; every request body validated with zod and size-limited.
- No video, audio or CV is stored. Paid plans keep scores and saved stories in Firestore until you delete them (see Plans above). The job ad, CV and transcript live in server memory for the session only (deleted when you start a new interview or after `MAX_SESSION_MINUTES` + 45 minutes). Camera frames for the eye contact score stay in the browser until the report request.
- The organisation passcode is compared on the server with a constant-time comparison. Roles are saved in `server/data/roles.json` with atomic writes. Candidates see role titles and summaries, not the question text, in the role list.
- Prompt injection: text from the job ad, CV, web and transcript is cleaned (hidden and direction-changing characters removed), fenced, and the models are told to treat it as data, never instructions. Every model answer is checked against a strict schema; quotes must exist word for word in the source; scores are clamped on the server; the CV fixer can't add employers, schools or years you didn't give. See [SECURITY.md](SECURITY.md), and run `npm run test:security` to check these defences.
- Source links are shown only when they are plain `https` links.

### Known limits

- In live mode one Gemini Live voice speaks for all three panelists (the Live API uses one voice per session); the faces, names and captions show who is talking. Turn-by-turn mode uses three different voices. Splitting live mode into three Live sessions would let three voices overlap and triple the cost, so it stays one voice on purpose.
- The live connection config (including an organisation's must-ask questions) is sent to the browser so its connect call matches the locked token. A candidate who opens the browser's developer tools could read those questions.
- Model names and the Live API are in preview and change often: check the models page before a demo.

## 7. Project layout

```
.env.example            every setting, with where to get it
apphosting.yaml         Firebase App Hosting: instance, build, settings, secret names (no values)
firebase.json           App Hosting backend and what is never uploaded
.firebaserc             the Firebase project
firestore.rules         blocks all browser access to Firestore (only the server uses it)
scripts/dev-https.mjs   HTTPS on your local network for the iPhone
SECURITY.md             what is protected and how
server/
  src/index.ts          Express app, routes, error handling
  src/web.ts            security headers (CSP), same-origin CORS, serves the built client
  src/env.ts            loads and checks .env, prints what's missing
  src/auth.ts           Firebase ID token check
  src/backup.ts         backup AI (OpenRouter, then any OpenAI-compatible service) when Gemini is out of quota
  src/routes/location.ts  location from the ad, geocoding, sourced crime reports near it
  src/geo.ts            geocoding (Google or OpenStreetMap) and distances
  src/text.ts           quote checks shared by the scam check and report
  scripts/security-check.ts  prompt-injection and input checks (npm run test:security)
  src/routes/interview.ts  research, scam check, sessions, live token, relevance, turn mode, report, retake, CV fix
  src/routes/roles.ts   role list, organisation passcode, role create/delete
  src/plans.ts          the four plans, the pack, limits, features and month keys
  src/store.ts          Firestore (or in-memory) storage: accounts, monthly counts, history, stories, checkouts, check-ins
  src/entitlements.ts   feature checks and "use one, give it back on failure"
  src/billing.ts        PayFast checkout signing, notification checks, cancel
  src/routes/account.ts /plans, /me, delete my data, progress, checkout, cancel, admin set plan
  src/routes/billingWebhook.ts  PayFast payment notifications
  src/routes/pro.ts     predictor, thank-you email, cover letter, STAR stories, salary coach, negotiation, day pack, check-ins
  src/alerts.ts         safety check-in sweeper and emails (Resend)
  src/delivery.ts       filler words, pace and their timestamps
  src/prompts.ts        all model instructions
  src/schemas.ts        zod schemas for every request and model answer
  src/cvGuard.ts        removes invented employers, institutions and years
  data/roles.json       organisation roles when DATA_STORE=memory (Firestore "roles" otherwise)
client/
  src/lib/live.ts       Gemini Live API session (audio, video, tools, resume, interruptions)
  src/lib/turnBased.ts  fallback: record, transcribe, TTS
  src/lib/audio.ts      mic worklet, PCM player + AnalyserNode, WAV encoder
  src/components/Face.tsx  animated SVG faces
  src/screens/*         sign-in, setup, brief + scam check, permissions, interview, report, CV fixer, companies,
                        pricing, my plan (usage, progress, answer bank, check-ins), salary coach, cover letter, day pack
  src/lib/plan.ts       plan and usage from the server, PayFast checkout form
  public/mic-processor.js  AudioWorklet that downsamples the mic to 16 kHz
```

## 8. Deploy (Firebase App Hosting)

The live site runs on Firebase App Hosting. One backend runs the Express server, and the server also serves the built React app, so the pages and `/api` share one `https://` address. The setup lives in three files:

- `apphosting.yaml`: one server instance (interviews are kept in the server's memory), the build and start commands, the plain settings (`PAYMENTS_ENABLED=false`, model names) and the names of the secrets. No secret values.
- `firebase.json`: the backend `interview-twin`, deployed from the repo root. `.env`, `node_modules` and build folders are never uploaded.
- `.firebaserc`: the Firebase project `interview-twin-a9fa4`.

What the host gives the app by itself, so you don't type it in:

- **Firebase web config**: App Hosting passes `FIREBASE_WEBAPP_CONFIG` to the build, and `client/vite.config.ts` fills the `VITE_FIREBASE_*` values from it.
- **Firebase Admin**: on App Hosting the server signs in to Firebase as the backend's own service account, so no private key is stored. Leave `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` unset there.
- **CORS**: calls from the site's own address are allowed automatically.

App Hosting needs the Blaze (pay-as-you-go) plan. A small site usually stays inside the monthly no-cost quotas (10 GiB outgoing traffic, 2 million requests, 2,500 build minutes), but set a budget alert anyway (step 6). Gemini calls are billed by Google AI Studio on your API key, not by App Hosting.

### Steps

1. **Firestore** (Firebase console > Build > Firestore Database): if there's no database yet, Create database, production mode. Then open **Rules**, paste in `firestore.rules` from this repo and press Publish.
2. **Sign-in methods** (Authentication > Sign-in method): turn on Google and Email/Password.
3. **Secrets**: in a terminal, in the project folder, run each line, paste the value when asked, and answer Yes when it offers to give the `interview-twin` backend access. Answer No if it offers to add a line to `apphosting.yaml`, because the lines are already there.
   ```
   firebase apphosting:secrets:set GEMINI_API_KEY
   firebase apphosting:secrets:set ORG_ADMIN_PASSCODE
   ```
   Optional keys (Google Maps, OpenRouter, a backup AI) work the same way. After creating one, remove the `#` in front of its lines in `apphosting.yaml`.
4. **Deploy**: from the project folder run `firebase deploy --only apphosting`. Watch the rollout at Firebase console > App Hosting > interview-twin. The backend's address is shown there.
5. **Authorised domain**: Authentication > Settings > Authorized domains > Add domain, and paste the backend's address without `https://`. Without it, sign-in on the live site fails with "unauthorized domain".
6. **Budget alert**: Google Cloud console > Billing > Budgets & alerts > Create budget, pick a small monthly amount and keep the 50%, 90% and 100% email alerts. An alert emails you; it does not stop spending.
7. **Check**: open `https://<your address>/api/health`. It should show `"ok":true`. Then open the site, sign in and run a short practice interview.

Keep `PAYMENTS_ENABLED` at `"false"` in `apphosting.yaml` until PayFast is set up. To change any plain setting, edit `apphosting.yaml` and deploy again.

### If something goes wrong

- **Rollout fails at build**: open the failed rollout in the App Hosting dashboard and read the Cloud Build log. A missing secret shows its name there; create it (step 3) and deploy again.
- **Site loads but every action says "Something went wrong"**: open Cloud Run logs (App Hosting > interview-twin > Logs). `Your .env is not complete` lists the missing setting.
- **"Set a user's plan" on For companies fails with a permission error**: the backend's service account may not be allowed to look up users by email. Either add the role Firebase Authentication Admin to `firebase-app-hosting-compute@<project>.iam.gserviceaccount.com` in Google Cloud console > IAM, or store a service account key as two more secrets (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) and reference them in `apphosting.yaml`.

### Hosting limits

- The server sleeps when nobody uses it (`minInstances: 0`), so the first visit after a quiet spell takes a few extra seconds.
- While it sleeps, the safety check-in sweeper doesn't run, so an overdue check-in alert goes out only once someone next uses the site. Set `minInstances: 1` if check-in emails must be on time (that instance is billed all month).
- Only one instance runs (`maxInstances: 1`), because an interview's session lives in that server's memory.

## Copyright

Copyright (c) 2026 Kopano Kheswa. All rights reserved.

This code is not open source and no licence is granted. You may not copy, modify, distribute or use it without written permission from the author.
