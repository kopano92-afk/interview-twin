/** Lower-case, punctuation-free form used to check that a quote really appears in a source. */
export const normalizeQuote = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Keeps only red flags whose quote appears word for word in the job ad. */
export function keepQuotedFlags<T extends { quote: string }>(jobAd: string, flags: T[]): T[] {
  const adNorm = normalizeQuote(jobAd);
  return flags.filter((f) => !f.quote.trim() || adNorm.includes(normalizeQuote(f.quote)));
}
