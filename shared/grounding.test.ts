import { describe, expect, it } from "vitest";
import { checkFact, extractDates, matchQuote, quoteDigits, amountDigits, textWords } from "./grounding.js";
import type { Fact, OcrWord } from "./schema.js";

function words(text: string, line = 0): OcrWord[] {
  return text.split(" ").map((t, i) => ({ text: t, confidence: 90, line, box: { x: i * 50, y: line * 20, w: 45, h: 18 } }));
}

const fact = (p: Partial<Fact>): Fact => ({
  id: "f1",
  kind: "other",
  label: "",
  value: "",
  date: null,
  quote: "",
  explanation: "",
  ...p,
});

describe("matchQuote", () => {
  const page = words("Felhívjuk figyelmét, hogy a hiányzó dokumentumokat a kézhezvételtől számított 15 napon belül pótolja.");

  it("finds an exact quote", () => {
    expect(matchQuote("a kézhezvételtől számított 15 napon belül", page).score).toBe(1);
  });

  it("survives lost accents and OCR typos", () => {
    const noisy = words("Felhivjuk figyelmet, hogy a hianyzo dokumentumokat a kezhezveteltol szamitott 15 napon belul potolja.");
    expect(matchQuote("a kézhezvételtől számított 15 napon belül", noisy).score).toBe(1);
  });

  it("does not let numbers fuzzy-match", () => {
    expect(matchQuote("számított 16 napon belül", page).score).toBeLessThan(1);
  });

  it("reports a wrong number even when the rest matches", () => {
    const m = matchQuote("a kézhezvételtől számított 16 napon belül", page);
    expect(m.missingNumbers).toEqual(["16"]);
  });

  it("penalises quotes stitched from scattered words", () => {
    const p = words("Tell the reader that no payment or action is required");
    expect(matchQuote("no payment is required", p).score).toBeLessThan(0.85);
  });

  it("scores an invented quote low", () => {
    expect(matchQuote("a befizetést december 31-ig kell teljesíteni", page).score).toBeLessThan(0.4);
  });
});

describe("extractDates", () => {
  it.each([
    ["Fizetési határidő: 2026.12.20.", "2026-12-20"],
    ["határidő 2026. december 20.", "2026-12-20"],
    ["bis zum 15. Januar 2027", "2027-01-15"],
    ["due by 3 February 2027", "2027-02-03"],
    ["due by February 3, 2027", "2027-02-03"],
    ["bis 31.12.2026", "2026-12-31"],
  ])("%s", (text, date) => expect(extractDates(text)).toContain(date));
});

describe("amounts", () => {
  it("normalises separators", () => {
    expect(amountDigits("HUF 48350")).toBe("48350");
    expect(quoteDigits("összesen 48 350 Ft")).toContain("48350");
    expect(quoteDigits("total 1,250.00 EUR")).toContain("1250");
  });
});

describe("checkFact", () => {
  const page = [...words("Fizetendő összeg: 48 350 Ft", 0), ...words("Fizetési határidő: 2026.12.20.", 1)];

  it("verifies a fact whose quote and value are on the page", () => {
    const c = checkFact(fact({ kind: "amount", value: "HUF 48350", quote: "Fizetendő összeg: 48 350 Ft" }), page);
    expect(c.status).toBe("verified");
    expect(c.boxes).toHaveLength(1);
  });

  it("downgrades a real quote with a misread date", () => {
    const c = checkFact(fact({ kind: "deadline", value: "2026-12-28", date: "2026-12-28", quote: "Fizetési határidő: 2026.12.20." }), page);
    expect(c.status).toBe("partial");
    expect(c.valueConsistent).toBe(false);
  });

  it("flags a fact that is not on the page", () => {
    const c = checkFact(fact({ kind: "amount", value: "HUF 5000", quote: "Késedelmi díj: 5 000 Ft" }), page);
    expect(c.status).toBe("unverified");
    expect(c.boxes).toHaveLength(0);
  });
});

describe("text sources (emails)", () => {
  const text = "Sehr geehrte Mieterin,\n\nbitte vereinbaren Sie bis spätestens 14.12.2026 einen Ersatztermin.\nGebühr: 35,00 EUR.";
  const ws = textWords(text, 1);
  const fact = (quote: string, value = "x"): Fact => ({ id: "f1", kind: "deadline", label: "", value, date: null, quote, explanation: "" });

  it("keeps character offsets and the page", () => {
    expect(ws[0]).toMatchObject({ text: "Sehr", start: 0, end: 4, page: 1, line: 0 });
    expect(text.slice(ws[3].start, ws[3].end)).toBe("bitte");
    expect(ws[3].line).toBe(2);
  });

  it("highlights a verified quote as one span, not boxes", () => {
    const c = checkFact(fact("bis spätestens 14.12.2026 einen Ersatztermin"), ws);
    expect(c.status).toBe("verified");
    expect(c.boxes).toEqual([]);
    expect(c.spans).toHaveLength(1);
    expect(text.slice(c.spans[0].start, c.spans[0].end)).toBe("bis spätestens 14.12.2026 einen Ersatztermin.");
  });

  it("still catches a wrong number in an email", () => {
    expect(checkFact(fact("bis spätestens 15.12.2026 einen Ersatztermin"), ws).status).not.toBe("verified");
  });
});

describe("several pages", () => {
  it("puts each highlight on the page its words are on", () => {
    const p0 = words("Page one text here", 0).map((w) => ({ ...w, page: 0 }));
    const p1 = words("Pay 48350 HUF by Friday", 0).map((w) => ({ ...w, page: 1 }));
    const c = checkFact({ id: "f", kind: "amount", label: "", value: "HUF 48350", date: null, quote: "Pay 48350 HUF by Friday", explanation: "" }, [...p0, ...p1]);
    expect(c.status).toBe("verified");
    expect(c.boxes).toHaveLength(1);
    expect(c.boxes[0].page).toBe(1);
  });
});
