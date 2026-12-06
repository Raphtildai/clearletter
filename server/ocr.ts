import path from "node:path";
import { createWorker, type Worker } from "tesseract.js";
import type { OcrWord } from "../shared/schema.js";

// English, Hungarian, German: the letters a student in Central Europe meets most.
const LANGS = (process.env.OCR_LANGS ?? "eng+hun+deu").split("+");

let workerP: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function worker(): Promise<Worker> {
  workerP ??= createWorker(LANGS, 1, { cachePath: path.resolve(".tesscache") });
  return workerP;
}

export interface OcrResult {
  words: OcrWord[];
  text: string;
  meanConfidence: number;
}

/** Word-level OCR with boxes. Runs one job at a time on a single shared worker. */
export function ocr(image: Buffer): Promise<OcrResult> {
  const job = queue.then(async () => {
    const w = await worker();
    const { data } = await w.recognize(image, {}, { blocks: true, text: true });
    const words: OcrWord[] = [];
    let line = 0;
    for (const block of data.blocks ?? [])
      for (const para of block.paragraphs)
        for (const l of para.lines) {
          for (const wd of l.words) {
            if (!wd.text.trim()) continue;
            const { x0, y0, x1, y1 } = wd.bbox;
            words.push({ text: wd.text, confidence: wd.confidence, line, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } });
          }
          line++;
        }
    const meanConfidence = words.length ? words.reduce((s, w) => s + w.confidence, 0) / words.length : 0;
    return { words, text: data.text, meanConfidence: Math.round(meanConfidence) };
  });
  queue = job.catch(() => undefined);
  return job;
}
