import { z } from "zod/v4";

/**
 * What Claude must return for one letter. Every fact carries a verbatim quote from
 * the letter, so the server can check it against text that OCR read independently.
 */
export const FactSchema = z.object({
  id: z.string().describe("Short id: f1, f2, …"),
  kind: z.enum(["deadline", "amount", "reference", "action", "contact", "consequence", "other"]),
  label: z.string().describe("Short label in the output language, e.g. 'Pay by' or 'Case number'"),
  value: z
    .string()
    .describe(
      "Normalised value. Deadlines: YYYY-MM-DD when the letter gives a calendar date, else the rule in words. Amounts: '<ISO currency> <number without separators>', e.g. 'HUF 48350' or 'EUR 12.50'. Otherwise short text.",
    ),
  date: z
    .string()
    .nullable()
    .describe(
      "YYYY-MM-DD only when the letter states this exact calendar date. Null for deadlines counted from an event, such as 'within 15 days of receipt'.",
    ),
  quote: z
    .string()
    .describe(
      "The exact words from the letter, in its original language, that state this fact. Copy character for character; never translate or paraphrase. One sentence or less.",
    ),
  explanation: z.string().describe("One sentence in the output language: what this means for the reader"),
});

export const AnalysisSchema = z.object({
  is_letter: z.boolean().describe("False if the input is not an official letter, notice, bill, form, or an email from an organisation about such a matter"),
  readable: z.enum(["good", "partial", "poor"]),
  language: z.string().describe("Language of the letter, in English, e.g. 'Hungarian'"),
  document_type: z.string().describe("In the output language, e.g. 'Request for missing documents'"),
  sender: z.string().nullable(),
  urgency: z.enum(["act_now", "act_soon", "info_only", "unclear"]),
  summary: z.string().describe("At most three plain sentences in the output language"),
  facts: z.array(FactSchema),
  actions: z.array(
    z.object({
      step: z.string().describe("One concrete thing the reader should do, in the output language"),
      fact_id: z.string().nullable().describe("Id of the deadline fact this step depends on, if any"),
    }),
  ),
  questions: z.array(z.string()).describe("What the reader should ask the sender or check, where the letter is ambiguous"),
  reply: z
    .object({ language: z.string(), text: z.string() })
    .nullable()
    .describe("A short polite reply in the letter's language when a reply makes sense, else null. Use [placeholders] for unknown details."),
  caveats: z.array(z.string()).describe("Anything you could not read or are unsure about, in the output language"),
});

export type Analysis = z.infer<typeof AnalysisSchema>;
export type Fact = z.infer<typeof FactSchema>;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Index into AnalyzeResponse.pages (0 when there is only one page). */
  page?: number;
}

/** A highlighted character range in a text page (an email). */
export interface Span {
  page: number;
  start: number;
  end: number;
}

export interface OcrWord {
  text: string;
  confidence: number;
  box: Box;
  line: number;
  page?: number;
  /** Character offsets, for words that come from text (emails) rather than from OCR. */
  start?: number;
  end?: number;
}

export type VerifyStatus = "verified" | "partial" | "unverified";

export interface FactCheck {
  /** Share of the quote's words found, in order, in the OCR text (0–1). */
  quoteScore: number;
  /** Whether the normalised date/amount appears in the quote. Null when there is nothing to compare. */
  valueConsistent: boolean | null;
  status: VerifyStatus;
  boxes: Box[];
  spans: Span[];
  note: string | null;
}

export interface CheckedFact extends Fact {
  check: FactCheck;
}

export type Page =
  | { kind: "image"; label: string; width: number; height: number; dataUrl: string }
  | { kind: "email"; label: string; from: string; to: string; subject: string; date: string | null; text: string };

export interface AnalyzeResponse {
  analysis: Omit<Analysis, "facts"> & { facts: CheckedFact[] };
  pages: Page[];
  ocr: { wordCount: number; meanConfidence: number };
  timings: { ocrMs: number; modelMs: number; totalMs: number };
  model: string;
}
