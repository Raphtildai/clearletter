import type { Span, Box, Fact, FactCheck, OcrWord, VerifyStatus } from "./schema.js";

/** Lowercase, drop accents (OCR often loses them) and punctuation. */
export function normalizeToken(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function tokenize(s: string): string[] {
  return s.split(/\s+/).map(normalizeToken).filter(Boolean);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Two tokens match if equal, or (for longer words) close enough to survive OCR noise. Numbers must match exactly. */
export function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;
  const len = Math.max(a.length, b.length);
  if (len <= 3) return false;
  return 1 - levenshtein(a, b) / len >= 0.75;
}

export interface QuoteMatch {
  score: number;
  wordIndexes: number[];
  /** Numbers in the quote that were not found in the matched text. A wrong digit is the most dangerous error. */
  missingNumbers: string[];
}

/**
 * Finds where a quote sits in the OCR words: the window with the longest in-order
 * fuzzy match (LCS over tokens). Score = matched quote tokens / quote tokens.
 */
export function matchQuote(quote: string, words: OcrWord[]): QuoteMatch {
  const q = tokenize(quote);
  const numbers = q.filter((t) => /\d/.test(t));
  if (!q.length) return { score: 0, wordIndexes: [], missingNumbers: [] };
  // OCR words can contain several tokens (rare) — flatten, remembering the source word.
  const toks: { t: string; w: number }[] = [];
  words.forEach((wd, w) => tokenize(wd.text).forEach((t) => toks.push({ t, w })));
  if (!toks.length) return { score: 0, wordIndexes: [], missingNumbers: numbers };

  const span = q.length + Math.max(3, Math.ceil(q.length * 0.3));
  let best: QuoteMatch = { score: 0, wordIndexes: [], missingNumbers: numbers };
  const eq = new Map<string, boolean>();
  const same = (a: string, b: string) => {
    const k = a + "\u0000" + b;
    let v = eq.get(k);
    if (v === undefined) eq.set(k, (v = tokensMatch(a, b)));
    return v;
  };

  for (let start = 0; start < toks.length; start++) {
    // Only start where the window can begin a match, to keep this fast.
    if (!q.slice(0, 3).some((qt) => same(qt, toks[start].t))) continue;
    const win = toks.slice(start, start + span);
    // LCS table
    const dp: number[][] = Array.from({ length: q.length + 1 }, () => new Array(win.length + 1).fill(0));
    for (let i = 1; i <= q.length; i++)
      for (let j = 1; j <= win.length; j++)
        dp[i][j] = same(q[i - 1], win[j - 1].t) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    const lcs = dp[q.length][win.length];
    if (lcs / q.length <= best.score) continue;
    // Backtrack to find which page words matched and which quote tokens they matched.
    const idx: number[] = [];
    const pos: number[] = [];
    const matchedQ = new Set<number>();
    let i = q.length;
    let j = win.length;
    while (i > 0 && j > 0) {
      if (same(q[i - 1], win[j - 1].t) && dp[i][j] === dp[i - 1][j - 1] + 1) {
        idx.push(win[j - 1].w);
        pos.push(j - 1);
        matchedQ.add(i - 1);
        i--;
        j--;
      } else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
      else j--;
    }
    // Words inserted between the matches lower the score: a quote stitched together
    // from scattered words is not the same as the sentence on the page.
    const used = pos.length ? Math.max(...pos) - Math.min(...pos) + 1 : 0;
    const score = lcs / Math.max(q.length, used);
    if (score > best.score) {
      best = {
        score,
        wordIndexes: [...new Set(idx)].sort((a, b) => a - b),
        missingNumbers: q.filter((t, k) => /\d/.test(t) && !matchedQ.has(k)),
      };
      if (score === 1) break;
    }
  }
  return best;
}

/** One highlight rectangle per OCR line the quote touches, on the page it is on. */
export function boxesFor(wordIndexes: number[], words: OcrWord[]): Box[] {
  const byLine = new Map<string, Box>();
  for (const i of wordIndexes) {
    const { box, line, page = 0, start } = words[i];
    if (start !== undefined) continue; // text words are highlighted as spans
    const key = `${page}:${line}`;
    const cur = byLine.get(key);
    if (!cur) byLine.set(key, { ...box, page });
    else {
      const x1 = Math.max(cur.x + cur.w, box.x + box.w);
      const y1 = Math.max(cur.y + cur.h, box.y + box.h);
      cur.x = Math.min(cur.x, box.x);
      cur.y = Math.min(cur.y, box.y);
      cur.w = x1 - cur.x;
      cur.h = y1 - cur.y;
    }
  }
  return [...byLine.values()];
}

/** Character ranges for matched words that came from text, merging neighbours on the same line. */
export function spansFor(wordIndexes: number[], words: OcrWord[]): Span[] {
  const spans: (Span & { line: number })[] = [];
  for (const i of [...wordIndexes].sort((a, b) => a - b)) {
    const { start, end, page = 0, line } = words[i];
    if (start === undefined || end === undefined) continue;
    const last = spans.at(-1);
    if (last && last.page === page && last.line === line && start - last.end <= 40) last.end = end;
    else spans.push({ page, start, end, line });
  }
  return spans.map(({ page, start, end }) => ({ page, start, end }));
}

/** Words of a text source (an email), with offsets so a matched quote can be highlighted in place. */
export function textWords(text: string, page: number): OcrWord[] {
  const out: OcrWord[] = [];
  let line = 0;
  let last = 0;
  for (const m of text.matchAll(/\S+/g)) {
    line += (text.slice(last, m.index).match(/\n/g) ?? []).length;
    last = m.index;
    out.push({ text: m[0], confidence: 100, line, page, start: m.index, end: m.index + m[0].length, box: { x: 0, y: 0, w: 0, h: 0 } });
  }
  return out;
}

const MONTHS: Record<string, number> = {};
[
  ["january", "januar", "jan", "janner"],
  ["february", "februar", "feb"],
  ["march", "marcius", "marz", "mar"],
  ["april", "aprilis", "apr"],
  ["may", "majus", "mai"],
  ["june", "junius", "juni", "jun"],
  ["july", "julius", "juli", "jul"],
  ["august", "augusztus", "aug"],
  ["september", "szeptember", "sep", "sept"],
  ["october", "oktober", "okt", "oct"],
  ["november", "nov"],
  ["december", "dezember", "dec", "dez"],
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));

const iso = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;

/** Every calendar date written in the text (Hungarian, English, German formats). */
export function extractDates(text: string): string[] {
  const t = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const out = new Set<string>();
  const add = (v: string | null) => v && out.add(v);
  // 2026.12.15  2026-12-15  2026. 12. 15.
  for (const m of t.matchAll(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/g)) add(iso(+m[1], +m[2], +m[3]));
  // 15.12.2026  15/12/2026 (day first — the European convention)
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{4})/g)) add(iso(+m[3], +m[2], +m[1]));
  // 2026. december 15.
  for (const m of t.matchAll(/(\d{4})\.?\s+([a-z]+)\.?\s+(\d{1,2})/g)) if (MONTHS[m[2]]) add(iso(+m[1], MONTHS[m[2]], +m[3]));
  // 15 December 2026 / 15. Dezember 2026
  for (const m of t.matchAll(/(\d{1,2})\.?\s+([a-z]+)\.?,?\s+(\d{4})/g)) if (MONTHS[m[2]]) add(iso(+m[3], MONTHS[m[2]], +m[1]));
  // December 15, 2026
  for (const m of t.matchAll(/([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/g)) if (MONTHS[m[1]]) add(iso(+m[3], MONTHS[m[1]], +m[2]));
  return [...out];
}

/** Digits of the main number in an amount like 'HUF 48350' or 'EUR 12.50'. */
export function amountDigits(value: string): string | null {
  const m = value.match(/\d[\d\s.,]*/);
  if (!m) return null;
  let n = m[0].trim().replace(/\s/g, "");
  // drop a trailing decimal part of zeros: 48350.00 -> 48350
  n = n.replace(/[.,]0{1,2}$/, "");
  return n.replace(/[.,]/g, "");
}

export function quoteDigits(quote: string): string {
  return quote.replace(/(?<=\d)[\s.,](?=\d{3}\b)/g, "").replace(/[.,]0{2}\b/g, "").replace(/[^\d]+/g, " ");
}

export function checkValue(fact: Fact): { ok: boolean | null; note: string | null } {
  if (fact.kind === "deadline" && fact.date) {
    const dates = extractDates(fact.quote);
    if (dates.includes(fact.date)) return { ok: true, note: null };
    if (dates.length) return { ok: false, note: `The quoted text says ${dates.join(", ")}, not ${fact.date}.` };
    return { ok: false, note: `The date ${fact.date} is not written in the quoted text — check it on the letter.` };
  }
  if (fact.kind === "amount") {
    const d = amountDigits(fact.value);
    if (!d) return { ok: null, note: null };
    const ok = quoteDigits(fact.quote).split(" ").includes(d);
    return ok ? { ok: true, note: null } : { ok: false, note: `The amount ${fact.value} does not appear in the quoted text.` };
  }
  return { ok: null, note: null };
}

export const VERIFIED_AT = 0.85;
export const PARTIAL_AT = 0.6;

export function checkFact(fact: Fact, words: OcrWord[]): FactCheck {
  const match = matchQuote(fact.quote, words);
  const value = checkValue(fact);
  let status: VerifyStatus = match.score >= VERIFIED_AT ? "verified" : match.score >= PARTIAL_AT ? "partial" : "unverified";
  let note = value.note;
  if (match.missingNumbers.length && status === "verified") {
    status = "partial";
    note ??= `The number ${match.missingNumbers.join(", ")} in this quote is not on the page.`;
  }
  if (value.ok === false && status === "verified") status = "partial";
  if (status === "unverified" && !note) note = "These words could not be found in the letter. Treat this fact with care.";
  if (status === "partial" && !note) note = "Only part of the quoted text was found on the page.";
  return {
    quoteScore: Math.round(match.score * 100) / 100,
    valueConsistent: value.ok,
    status,
    boxes: status === "unverified" ? [] : boxesFor(match.wordIndexes, words),
    spans: status === "unverified" ? [] : spansFor(match.wordIndexes, words),
    note,
  };
}
