import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { parseEml, parsePasted } from "./email.js";
import { MAX_PAGES, runPipeline, type PipelineInput } from "./pipeline.js";

const app = express();
// Behind a host's load balancer (Render, Fly, cPanel), set TRUST_PROXY to the number of proxies
// so the per-visitor limit sees real client IPs. Left off, nobody can fake their IP.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: MAX_PAGES + 1, fieldSize: 200_000 } });
const PORT = Number(process.env.PORT ?? 8787);

// A public demo pays for every call: cap requests per IP.
const LIMIT = Number(process.env.RATE_LIMIT_PER_HOUR ?? 15);
const hits = new Map<string, number[]>();
// And a cap for everyone together, so a public link can't drain the API credits.
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT ?? 200);
let day = "";
let today = 0;

function allowed(ip: string): boolean {
  const now = Date.now();
  const d = new Date(now).toISOString().slice(0, 10);
  if (d !== day) [day, today] = [d, 0];
  if (today >= DAILY_LIMIT) return false;
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= LIMIT) return false;
  recent.push(now);
  hits.set(ip, recent);
  today++;
  return true;
}

const LANGUAGES = ["English", "Hungarian", "German", "Swahili", "French", "Spanish", "Arabic", "Ukrainian", "Chinese"];

const isEml = (f: Express.Multer.File) => f.mimetype === "message/rfc822" || /\.eml$/i.test(f.originalname);

/** Photos (one per page), an .eml file, or pasted email text — or a mix — become one document. */
async function toInput(files: Express.Multer.File[], pasted: string): Promise<PipelineInput> {
  const input: PipelineInput = { images: [], notes: [] };
  const emls = files.filter(isEml);
  if (emls.length > 1 || (emls.length && pasted.trim())) throw new Error("One email at a time, please.");
  if (emls.length) {
    const p = await parseEml(emls[0].buffer);
    input.email = p.email;
    input.images.push(...p.images);
    input.notes!.push(...p.notes);
  } else if (pasted.trim()) input.email = parsePasted(pasted);
  for (const f of files) {
    if (isEml(f)) continue;
    if (/^image\//.test(f.mimetype)) input.images.push({ data: f.buffer });
    else if (f.mimetype === "application/pdf") throw new Error("PDFs are not supported yet. Take a photo or screenshot of each page instead.");
    else throw new Error(`"${f.originalname}" is not a photo or an email. Use JPG, PNG, WebP or .eml.`);
  }
  if (input.images.length > MAX_PAGES) throw new Error(`At most ${MAX_PAGES} pages at a time.`);
  if (!input.images.length && !input.email?.text) throw new Error("Add a photo of the letter, an .eml file, or paste the email text.");
  return input;
}

app.post("/api/analyze", upload.array("files", MAX_PAGES + 1), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  let input: PipelineInput;
  try {
    input = await toInput(files, String(req.body?.text ?? ""));
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
  if (!allowed(req.ip ?? "?")) return res.status(429).json({ error: "The demo has reached its limit for now. Please try again later." });
  const lang = LANGUAGES.includes(req.body.language) ? req.body.language : "English";
  try {
    res.json(await runPipeline(input, lang));
  } catch (e) {
    console.error(e);
    const msg =
      e instanceof multer.MulterError
        ? e.message
        : e instanceof Anthropic.RateLimitError
        ? "The AI service is busy. Try again in a minute."
        : e instanceof Anthropic.APIError
          ? `AI service error (${e.status}).`
          : e instanceof Error
            ? e.message
            : "Something went wrong.";
    res.status(500).json({ error: msg });
  }
});

// Upload limits (too many or too large files) arrive here before the route runs.
app.use("/api", (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const msg = err instanceof multer.MulterError ? (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE" ? `At most ${MAX_PAGES} pages at a time.` : err.code === "LIMIT_FILE_SIZE" ? "Each file can be at most 12 MB." : err.message) : "Bad upload.";
  res.status(400).json({ error: msg });
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.get("/api/languages", (_req, res) => res.json(LANGUAGES));

const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

if (!process.env.ANTHROPIC_API_KEY) console.warn("ANTHROPIC_API_KEY is not set: /api/analyze will fail. Copy .env.example to .env.");
app.listen(PORT, () => console.log(`Clearletter on http://localhost:${PORT}`));
