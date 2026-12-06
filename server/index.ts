import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { runPipeline } from "./pipeline.js";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
const PORT = Number(process.env.PORT ?? 8787);

// A public demo pays for every call: cap requests per IP.
const LIMIT = Number(process.env.RATE_LIMIT_PER_HOUR ?? 15);
const hits = new Map<string, number[]>();
function allowed(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= LIMIT) return false;
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

const LANGUAGES = ["English", "Hungarian", "German", "Swahili", "French", "Spanish", "Arabic", "Ukrainian", "Chinese"];

app.post("/api/analyze", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Upload a photo of the letter." });
  if (!/^image\//.test(req.file.mimetype)) return res.status(400).json({ error: "Only photos or screenshots for now: JPG, PNG or WebP." });
  if (!allowed(req.ip ?? "?")) return res.status(429).json({ error: "Demo limit reached for this hour. Try again later." });
  const lang = LANGUAGES.includes(req.body.language) ? req.body.language : "English";
  try {
    res.json(await runPipeline(req.file.buffer, lang));
  } catch (e) {
    console.error(e);
    const msg =
      e instanceof Anthropic.RateLimitError
        ? "The AI service is busy. Try again in a minute."
        : e instanceof Anthropic.APIError
          ? `AI service error (${e.status}).`
          : e instanceof Error
            ? e.message
            : "Something went wrong.";
    res.status(500).json({ error: msg });
  }
});

app.get("/api/languages", (_req, res) => res.json(LANGUAGES));

const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

if (!process.env.ANTHROPIC_API_KEY) console.warn("ANTHROPIC_API_KEY is not set: /api/analyze will fail. Copy .env.example to .env.");
app.listen(PORT, () => console.log(`Clearletter on http://localhost:${PORT}`));
