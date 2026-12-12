import type { CvFix } from "../types";

export type Block =
  | { kind: "name"; text: string }
  | { kind: "sub"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "role"; left: string; right: string }
  | { kind: "para"; text: string }
  | { kind: "bullet"; text: string };

export function blocks(cv: CvFix): Block[] {
  const out: Block[] = [];
  out.push({ kind: "name", text: cv.candidateName || "[ADD: your name]" });
  if (cv.headline) out.push({ kind: "sub", text: cv.headline });
  if (cv.contactLine) out.push({ kind: "sub", text: cv.contactLine });
  out.push({ kind: "heading", text: "Profile" }, { kind: "para", text: cv.summary });
  if (cv.experience.length) {
    out.push({ kind: "heading", text: "Experience" });
    for (const e of cv.experience) {
      out.push({ kind: "role", left: `${e.title} · ${e.organisation}`, right: e.dates });
      for (const b of e.bullets) out.push({ kind: "bullet", text: b });
    }
  }
  if (cv.education.length) {
    out.push({ kind: "heading", text: "Education" });
    for (const e of cv.education) out.push({ kind: "role", left: `${e.qualification} · ${e.institution}`, right: e.dates });
  }
  if (cv.skills.length) out.push({ kind: "heading", text: "Skills" }, { kind: "para", text: cv.skills.join(" · ") });
  for (const x of cv.extras) {
    if (!x.items.length) continue;
    out.push({ kind: "heading", text: x.heading });
    for (const it of x.items) out.push({ kind: "bullet", text: it });
  }
  return out;
}

export function cvToPlainText(cv: CvFix): string {
  return blocks(cv)
    .map((b) =>
      b.kind === "heading"
        ? `\n${b.text.toUpperCase()}`
        : b.kind === "role"
          ? `${b.left} (${b.right})`
          : b.kind === "bullet"
            ? `• ${b.text}`
            : b.text,
    )
    .join("\n");
}
