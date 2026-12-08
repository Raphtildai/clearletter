import sharp from "sharp";
import { checkFact, textWords } from "../shared/grounding.js";
import type { AnalyzeResponse, OcrWord, Page } from "../shared/schema.js";
import { analyzeLetter, MODEL, type ModelPage } from "./analyze.js";
import { ocr } from "./ocr.js";

const MAX_EDGE = 1800;
export const MAX_PAGES = 6;

export interface EmailInput {
  from: string;
  to: string;
  subject: string;
  date: string | null;
  text: string;
}

export interface PipelineInput {
  /** Photos or scans, in reading order. */
  images: { data: Buffer; label?: string }[];
  /** An email; its image attachments should already be in `images`. */
  email?: EmailInput;
  /** Things the reader should know we skipped, e.g. a PDF attachment. */
  notes?: string[];
}

/** Pages in, checked analysis out. Nothing is stored. */
export async function runPipeline(input: PipelineInput | Buffer, outputLanguage = "English", today = new Date().toISOString().slice(0, 10)): Promise<AnalyzeResponse> {
  const inp: PipelineInput = Buffer.isBuffer(input) ? { images: [{ data: input }] } : input;
  if (!inp.images.length && !inp.email?.text.trim()) throw new Error("Nothing to read: add a photo or an email.");
  if (inp.images.length > MAX_PAGES) throw new Error(`At most ${MAX_PAGES} pages at a time.`);
  const t0 = Date.now();

  const pages: Page[] = [];
  const modelPages: ModelPage[] = [];
  const words: OcrWord[] = [];
  let ocrMs = 0;
  let ocrWords = 0;
  let confSum = 0;

  if (inp.email) {
    const e = inp.email;
    const page = pages.length;
    pages.push({ kind: "email", label: "Email", ...e });
    modelPages.push({ kind: "email", ...e });
    words.push(...textWords(e.text, page));
  }

  for (const [i, img] of inp.images.entries()) {
    // Apply EXIF rotation, cap the size, and use the same pixels for OCR, the model and the highlights.
    const { data: jpeg, info } = await sharp(img.data)
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    const [res, ms] = await timed(() => ocr(jpeg));
    ocrMs += ms;
    const page = pages.length;
    const label = img.label ?? (inp.images.length > 1 || inp.email ? `Page ${i + 1}` : "Letter");
    pages.push({ kind: "image", label, width: info.width, height: info.height, dataUrl: `data:image/jpeg;base64,${jpeg.toString("base64")}` });
    modelPages.push({ kind: "image", label, jpeg, ocrText: res.text });
    // Line numbers are per page; keep them apart so highlights never join two pages.
    words.push(...res.words.map((w) => ({ ...w, page })));
    ocrWords += res.words.length;
    confSum += res.meanConfidence * res.words.length;
  }

  const [analysis, modelMs] = await timed(() => analyzeLetter({ pages: modelPages, outputLanguage, today }));
  const facts = analysis.facts.map((f) => ({ ...f, check: checkFact(f, words) }));
  if (inp.notes?.length) analysis.caveats.push(...inp.notes);

  return {
    analysis: { ...analysis, facts },
    pages,
    ocr: { wordCount: ocrWords, meanConfidence: ocrWords ? Math.round(confSum / ocrWords) : 0 },
    timings: { ocrMs, modelMs, totalMs: Date.now() - t0 },
    model: MODEL,
  };
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const v = await fn();
  return [v, Date.now() - t];
}
