import sharp from "sharp";
import { checkFact } from "../shared/grounding.js";
import type { AnalyzeResponse } from "../shared/schema.js";
import { analyzeLetter, MODEL } from "./analyze.js";
import { ocr } from "./ocr.js";

const MAX_EDGE = 1800;

/** Photo in, checked analysis out. Nothing is stored. */
export async function runPipeline(input: Buffer, outputLanguage = "English", today = new Date().toISOString().slice(0, 10)): Promise<AnalyzeResponse> {
  const t0 = Date.now();
  // Apply EXIF rotation, cap the size, and use the same pixels for OCR, the model and the highlights.
  const { data: jpeg, info } = await sharp(input)
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer({ resolveWithObject: true });

  const [ocrRes, tOcr] = await timed(() => ocr(jpeg));
  const [analysis, tModel] = await timed(() => analyzeLetter({ jpeg, ocrText: ocrRes.text, outputLanguage, today }));

  const facts = analysis.facts.map((f) => ({ ...f, check: checkFact(f, ocrRes.words) }));

  return {
    analysis: { ...analysis, facts },
    image: { width: info.width, height: info.height, dataUrl: `data:image/jpeg;base64,${jpeg.toString("base64")}` },
    ocr: { wordCount: ocrRes.words.length, meanConfidence: ocrRes.meanConfidence },
    timings: { ocrMs: tOcr, modelMs: tModel, totalMs: Date.now() - t0 },
    model: MODEL,
  };
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const v = await fn();
  return [v, Date.now() - t];
}
