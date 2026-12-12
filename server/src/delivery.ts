import type { TranscriptTurn } from "./types.js";

/**
 * Delivery stats worked out in code from the transcript (no AI, so they can't be talked up):
 * filler words, speaking pace and answer length, with the time each filler moment happened.
 */

// Single-word fillers, plus a few multi-word ones. "like" and "so" only count in filler positions.
const SINGLE = new Set(["um", "umm", "uh", "uhh", "er", "erm", "ah", "eh", "hmm", "mm", "ja-no", "eish"]);
const PHRASES = ["you know", "i mean", "kind of", "sort of", "basically", "actually", "literally", "like i said"];

export interface FillerMoment {
  /** Seconds from the start of the interview. */
  t: number;
  word: string;
  context: string;
}

export interface DeliveryStats {
  answers: number;
  words: number;
  fillers: number;
  fillersPerMinute: number;
  wordsPerMinute: number | null;
  longestAnswerSeconds: number | null;
  topFillers: { word: string; count: number }[];
  moments: FillerMoment[];
  /** Plain-language tips from the numbers. */
  tips: string[];
}

const tokens = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}'\s-]+/gu, " ").split(/\s+/).filter(Boolean);

function countFillers(text: string): { word: string; index: number }[] {
  const w = tokens(text);
  const found: { word: string; index: number }[] = [];
  for (let i = 0; i < w.length; i++) {
    const word = w[i] ?? "";
    if (SINGLE.has(word)) found.push({ word, index: i });
    // "like" counts as filler when it isn't a verb after I/you/we/they ("I like Python" is fine).
    if (word === "like" && i > 0 && !["i", "you", "we", "they", "would", "really", "don't", "didn't", "also"].includes(w[i - 1] ?? "")) {
      found.push({ word: "like", index: i });
    }
  }
  const joined = ` ${w.join(" ")} `;
  for (const p of PHRASES) {
    let from = 0;
    for (;;) {
      const at = joined.indexOf(` ${p} `, from);
      if (at === -1) break;
      found.push({ word: p, index: joined.slice(0, at).split(" ").length - 1 });
      from = at + p.length + 1;
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

export function deliveryStats(transcript: TranscriptTurn[]): DeliveryStats {
  const answers = transcript
    .map((turn, i) => ({ turn, next: transcript[i + 1] }))
    .filter(({ turn }) => turn.speaker === "candidate" && turn.text.trim());
  let words = 0;
  let fillers = 0;
  let speakingMs = 0;
  let longest: number | null = null;
  const tally = new Map<string, number>();
  const moments: FillerMoment[] = [];

  for (const { turn, next } of answers) {
    const w = tokens(turn.text);
    words += w.length;
    const found = countFillers(turn.text);
    fillers += found.length;
    for (const f of found) tally.set(f.word, (tally.get(f.word) ?? 0) + 1);
    // Duration: from this answer's start to the next turn's start, when both times are known.
    let durMs: number | null = null;
    if (typeof turn.t === "number" && typeof next?.t === "number" && next.t > turn.t) durMs = Math.min(next.t - turn.t, 5 * 60_000);
    if (durMs !== null) {
      speakingMs += durMs;
      longest = Math.max(longest ?? 0, Math.round(durMs / 1000));
    }
    if (typeof turn.t === "number") {
      for (const f of found.slice(0, 3)) {
        // Place the moment inside the answer in proportion to where the word falls.
        const share = w.length ? f.index / w.length : 0;
        const t = Math.round(((turn.t ?? 0) + (durMs ?? 0) * share) / 1000);
        const ctx = w.slice(Math.max(0, f.index - 4), f.index + 5).join(" ");
        if (moments.length < 20) moments.push({ t, word: f.word, context: ctx });
      }
    }
  }

  const minutes = speakingMs > 0 ? speakingMs / 60_000 : words / 130; // fall back to an average pace
  const fillersPerMinute = minutes > 0 ? Math.round((fillers / minutes) * 10) / 10 : 0;
  const wordsPerMinute = speakingMs > 0 ? Math.round(words / minutes) : null;
  const tips: string[] = [];
  if (fillersPerMinute >= 4) tips.push(`You used about ${fillersPerMinute} filler words a minute. Try a short pause instead: silence sounds more confident than "um".`);
  else if (fillers > 0) tips.push(`Filler words were low at about ${fillersPerMinute} a minute. Keep it up.`);
  if (wordsPerMinute !== null && wordsPerMinute > 170) tips.push(`You spoke at about ${wordsPerMinute} words a minute, which is fast. Slow down a little so the panel can follow.`);
  if (wordsPerMinute !== null && wordsPerMinute < 100) tips.push(`You spoke at about ${wordsPerMinute} words a minute. A little more pace will sound more sure.`);
  if (longest !== null && longest > 120) tips.push(`Your longest answer ran about ${Math.round(longest / 60)} minutes. Aim for 1 to 2 minutes per answer.`);

  return {
    answers: answers.length,
    words,
    fillers,
    fillersPerMinute,
    wordsPerMinute,
    longestAnswerSeconds: longest,
    topFillers: [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([word, count]) => ({ word, count })),
    moments,
    tips,
  };
}
