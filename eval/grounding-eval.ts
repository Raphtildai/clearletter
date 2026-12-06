/**
 * Offline eval of the verification layer (no API key needed): OCR each eval image,
 * then check that true quotes verify and invented ones do not.
 * Usage: npm run eval:grounding
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { matchQuote, PARTIAL_AT, VERIFIED_AT } from "../shared/grounding.js";
import { ocr } from "../server/ocr.js";
import { CASES } from "./cases.js";

const rows: string[] = [];
/** Same rule as checkFact: verified needs a high score and every number found. */
function judge(q: string, words: Parameters<typeof matchQuote>[1]): [number, boolean] {
  const m = matchQuote(q, words);
  return [m.score, m.score >= VERIFIED_AT && m.missingNumbers.length === 0];
}
let tp = 0, fn = 0, tn = 0, fp = 0;

for (const c of CASES) {
  const img = await sharp(fs.readFileSync(path.join("eval/images", c.image)))
    .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  const t = Date.now();
  const res = await ocr(img);
  const ms = Date.now() - t;
  for (const q of c.trueQuotes) {
    const [s, ok] = judge(q, res.words);
    ok ? tp++ : fn++;
    rows.push(`| ${c.image} | true | ${q} | ${s.toFixed(2)} | ${ok ? "✓ verified" : s >= PARTIAL_AT ? "◐ partial" : "✗ MISSED"} |`);
  }
  for (const q of c.falseQuotes) {
    const [s, ok] = judge(q, res.words);
    ok ? fp++ : tn++;
    rows.push(`| ${c.image} | invented | ${q} | ${s.toFixed(2)} | ${ok ? "✗ WRONGLY VERIFIED" : s >= PARTIAL_AT ? "◐ partial (flagged)" : "✓ rejected"} |`);
  }
  console.log(`${c.image}: ${res.words.length} words, conf ${res.meanConfidence}%, ${ms} ms`);
}

const report = `# Grounding eval (OCR + quote matching, no LLM)

True quotes verified: **${tp}/${tp + fn}** · Invented quotes wrongly verified: **${fp}/${fp + tn}**

| Image | Quote | Text | Score | Result |
|---|---|---|---|---|
${rows.join("\n")}
`;
fs.writeFileSync("eval/grounding-results.md", report);
console.log(`\ntrue verified ${tp}/${tp + fn}, invented wrongly verified ${fp}/${fp + tn}\nreport: eval/grounding-results.md`);
process.exit(0);
