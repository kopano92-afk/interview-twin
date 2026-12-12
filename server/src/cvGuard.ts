import type { CvFix } from "./schemas.js";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Server-side guard against invented facts: every employer, institution and year in the
 * rewritten CV must appear in the original CV or the candidate's own interview answers.
 * Anything that does not is replaced with an [ADD: ...] marker and reported.
 */
export function guardCvFacts(cv: CvFix, sourceText: string): { cv: CvFix; warnings: string[] } {
  const source = ` ${norm(sourceText)} `;
  const sourceYears = new Set(sourceText.match(/\b(19|20)\d{2}\b/g) ?? []);
  const warnings: string[] = [];
  const isMarker = (s: string) => /\[ADD:/i.test(s);
  const known = (s: string) => isMarker(s) || !s.trim() || source.includes(` ${norm(s)} `);

  const fixYears = (text: string, where: string) =>
    text.replace(/\b(19|20)\d{2}\b/g, (y) => {
      if (sourceYears.has(y)) return y;
      warnings.push(`Removed the year ${y} in ${where}: it isn't in your CV or answers.`);
      return "[ADD: year]";
    });

  const out: CvFix = structuredClone(cv);
  out.experience = out.experience.map((e, i) => {
    const where = `experience ${i + 1}`;
    let organisation = e.organisation;
    if (!known(organisation)) {
      warnings.push(`"${organisation}" isn't in your CV or answers, so it was replaced with a note.`);
      organisation = "[ADD: employer name]";
    }
    return {
      ...e,
      organisation,
      dates: fixYears(e.dates, where),
      bullets: e.bullets.map((b) => fixYears(b, where)),
    };
  });
  out.education = out.education.map((ed, i) => {
    let institution = ed.institution;
    if (!known(institution)) {
      warnings.push(`"${institution}" isn't in your CV or answers, so it was replaced with a note.`);
      institution = "[ADD: institution]";
    }
    return { ...ed, institution, dates: fixYears(ed.dates, `education ${i + 1}`) };
  });
  out.summary = fixYears(out.summary, "the summary");
  out.extras = out.extras.map((x) => ({ ...x, items: x.items.map((it) => fixYears(it, x.heading)) }));

  // Make sure every marker in the text has a matching fill-in note.
  const markers = JSON.stringify([out.summary, out.experience, out.education, out.extras, out.headline, out.contactLine]).match(
    /\[ADD:[^\]]*\]/g,
  );
  for (const m of new Set(markers ?? [])) {
    const what = m.slice(5, -1).trim();
    if (!out.fillIns.some((f) => norm(f.whatToAdd).includes(norm(what)))) {
      out.fillIns.push({ section: "CV", whatToAdd: what });
    }
  }
  return { cv: out, warnings };
}
