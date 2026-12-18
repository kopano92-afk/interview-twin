# Design pass: "the interview dossier" (18 Dec 2026)

The old UI used the look most AI-generated apps share: near-black background, neon amber, pink and cyan,
heavy 900-weight system font everywhere, pill buttons, emoji-style glyph icons, identical rounded boxes with
gradient callouts, an amber uppercase label above every heading, a plain spinner for every wait and the
panel's faces inside circle rings.

The new direction treats each session like a prepared interview file:

- **Paper and ink** for the screens where you prepare (warm off-white paper, near-black ink, one clay accent),
  and a **dark studio** for the interview room so the faces stand out.
- **Type:** Fraunces (a serif with character) for headings and numbers, IBM Plex Sans for reading,
  IBM Plex Mono for labels, counts and timers. All three are self-hosted, so no call to Google Fonts.
- **Ruled layouts** instead of boxes everywhere: numbered steps, hairline rules, a ledger-style price list.
- **Colour has a job:** green for good, amber for caution, red for danger, clay for the one action that matters.
  Body text meets WCAG AA contrast (4.5:1 or better) in light mode.
- **Dark mode** follows the phone or computer setting.
- **Motion:** one short entrance per screen, a level meter under whoever is talking, and everything respects
  "reduce motion".
- **Copy:** clearer page headings and loading text; no claims the app can't back up (for example "Most popular" became "Our pick").

No behaviour changed. Typecheck, both builds and every check in `npm run test:security` pass.

## Files

| File | What changed |
| --- | --- |
| `client/package.json`, `package-lock.json` | Added `@fontsource-variable/fraunces`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` (self-hosted fonts). |
| `client/index.html` | New favicon (the two speech marks), light and dark `theme-color`, a page description for link previews. |
| `client/src/styles.css` | Rewritten as a design system: colour, type, spacing, radius and motion tokens; dark mode; every screen restyled. Old variable names (`--amber`, `--muted`, `--line` and so on) still work. |
| `client/src/components/Logo.tsx` | **New.** The logo mark and the "Interview *Twin*" wordmark. |
| `client/src/components/Icon.tsx` | **New.** Nine small line icons drawn for the app (mic, camera, shield, chart, pen, pin, eye, headphones, check), replacing glyph characters. |
| `client/src/components/Loader.tsx` | **New.** Full-page wait screen: three seats in the panel's colours light up in turn, with a label and a hint. |
| `client/src/components/Steps.tsx` | Steps show as a six-part ruled progress line (01 to 06); finished steps say "(done)" to screen readers instead of a tick glyph. |
| `client/src/components/Face.tsx` | Faces sit in a square portrait with a soft backdrop instead of a ring; new clothing colours (Thandi in plum with gold earrings and necklace, Sipho in teal with a collar, the CEO in a dark suit with a brass tie); name plate with role and a live voice-level meter. Blinking and audio-driven mouth are unchanged. |
| `client/src/types.ts` | Panel colours changed from neon to clay (Thandi), teal (Sipho) and brass (CEO). |
| `client/src/App.tsx` | Top bar uses the wordmark; "For companies" hides on small phones; auth wait and scoring use the new Loader. |
| `client/src/screens/SignIn.tsx` | Landing page rebuilt: headline with an italic "before", the panel lineup with one typical question each, sign-in card with "first practice round is free", a four-step "How a session runs", "What you walk away with" with icons, and a footer. |
| `client/src/screens/Setup.tsx` | Page heading block; numbered sections 01 to 03; character counts as small mono counters. |
| `client/src/screens/Brief.tsx` | Page heading block; scam check shows a coloured verdict with a stamp ("Checked", "Be careful", "Warning"); voice type shown as a plain tag. |
| `client/src/screens/Permissions.tsx` | Page heading block; each permission is a ruled row with an icon and a bold title. |
| `client/src/screens/InterviewRoom.tsx` | "Live" or "Turn by turn" badge; status line read out to screen readers; timer shows used and total time; "You" label on your camera; captions as a transcript with each speaker's name in their colour. |
| `client/src/screens/ReportView.tsx` | Strengths marked with +, things to work on marked with an arrow. |
| `client/src/screens/Pricing.tsx` | Page heading block; "Most popular" became "Our pick", pinned to the corner of the Pro column. |
| `client/src/screens/CvFixer.tsx`, `client/src/screens/Account.tsx` | Full-page waits use the new Loader. |
| `client/src/lib/safetyMap.ts` | Map rings, heat colours and the job marker match the new palette while staying visible on satellite imagery. |
| `client/src/lib/cvPdf.ts`, `client/src/lib/textPdf.ts` | PDF section headings use the clay accent; "[ADD: ...]" notes use the darker amber. |
| `README.md` | One line saying the app was built with AI coding assistants and that I review and own every change. |
