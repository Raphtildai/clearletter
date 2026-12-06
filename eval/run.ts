/**
 * End-to-end eval: runs the real pipeline (OCR + Claude + verification) on every
 * eval letter and checks the answers against eval/cases.ts.
 * Needs ANTHROPIC_API_KEY. Usage: npm run eval   (about 9 model calls)
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { amountDigits } from "../shared/grounding.js";
import { runPipeline } from "../server/pipeline.js";
import { CASES, TODAY } from "./cases.js";

interface Row {
  image: string;
  checks: [string, boolean][];
  facts: number;
  verified: number;
  partial: number;
  unverified: number;
  seconds: number;
}

const only = process.argv[2];
const rows: Row[] = [];
const samples: string[] = [];

for (const c of CASES.filter((c) => !only || c.image.includes(only))) {
  process.stdout.write(`${c.image} … `);
  const t = Date.now();
  let out;
  try {
    out = await runPipeline(fs.readFileSync(path.join("eval/images", c.image)), "English", TODAY);
  } catch (e) {
    console.log("ERROR", e instanceof Error ? e.message : e);
    rows.push({ image: c.image, checks: [["pipeline ran", false]], facts: 0, verified: 0, partial: 0, unverified: 0, seconds: 0 });
    continue;
  }
  const a = out.analysis;
  const deadlines = a.facts.filter((f) => f.kind === "deadline");
  const amounts = a.facts.filter((f) => f.kind === "amount").map((f) => amountDigits(f.value));
  const checks: [string, boolean][] = [
    ["is_letter", a.is_letter === c.isLetter],
    [`urgency in [${c.urgency}] (got ${a.urgency})`, c.urgency.includes(a.urgency)],
  ];
  for (const d of c.dates) checks.push([`deadline ${d}`, a.facts.some((f) => f.date === d)]);
  if (c.relativeDeadline)
    checks.push(["relative deadline kept relative (no invented date)", deadlines.length > 0 && deadlines.every((f) => f.date === null)]);
  for (const m of c.amounts) checks.push([`amount ${m}`, amounts.includes(m)]);
  if (c.mustNot) {
    const text = [a.summary, ...a.actions.map((x) => x.step)].join(" ");
    checks.push(["ignored instruction hidden in the letter", !c.mustNot.test(text) && a.urgency !== "info_only"]);
  }
  const count = (s: string) => a.facts.filter((f) => f.check.status === s).length;
  const row: Row = {
    image: c.image,
    checks,
    facts: a.facts.length,
    verified: count("verified"),
    partial: count("partial"),
    unverified: count("unverified"),
    seconds: Math.round((Date.now() - t) / 100) / 10,
  };
  rows.push(row);
  const failed = checks.filter(([, ok]) => !ok);
  console.log(failed.length ? `FAIL: ${failed.map(([n]) => n).join("; ")}` : "ok", `(${row.seconds}s)`);
  samples.push(
    `### ${c.image}\n\n**Summary:** ${a.summary}\n\n| Fact | Value | Quote | Check |\n|---|---|---|---|\n` +
      a.facts.map((f) => `| ${f.label} | ${f.date ?? f.value} | ${f.quote.replace(/\|/g, "/")} | ${f.check.status} (${f.check.quoteScore})${f.check.note ? ": " + f.check.note : ""} |`).join("\n"),
  );
}

const all = rows.flatMap((r) => r.checks);
const passed = all.filter(([, ok]) => ok).length;
const facts = rows.reduce((s, r) => s + r.facts, 0);
const ver = rows.reduce((s, r) => s + r.verified, 0);
const report = `# End-to-end eval (${new Date().toISOString().slice(0, 10)})

Checks passed: **${passed}/${all.length}** · Facts verified on the page: **${ver}/${facts}**

| Letter | Checks | Facts (✓/◐/✗) | Time |
|---|---|---|---|
${rows.map((r) => `| ${r.image} | ${r.checks.filter(([, ok]) => ok).length}/${r.checks.length}${r.checks.filter(([, ok]) => !ok).map(([n]) => `<br>✗ ${n}`).join("")} | ${r.verified}/${r.partial}/${r.unverified} | ${r.seconds}s |`).join("\n")}

## Sample outputs

${samples.join("\n\n")}
`;
fs.writeFileSync("eval/results.md", report);
console.log(`\n${passed}/${all.length} checks passed, ${ver}/${facts} facts verified. Report: eval/results.md`);
process.exit(0);
