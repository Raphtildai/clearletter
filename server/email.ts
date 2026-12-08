import { simpleParser, type AddressObject } from "mailparser";
import type { EmailInput } from "./pipeline.js";

const MAX_TEXT = 20_000;

const addr = (a: AddressObject | AddressObject[] | undefined) => (Array.isArray(a) ? a.map((x) => x.text).join(", ") : a?.text ?? "");

/** Plain text from HTML mail: keep line breaks, drop tags, decode the common entities. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface ParsedEmail {
  email: EmailInput;
  images: { data: Buffer; label: string }[];
  notes: string[];
}

/** An .eml file: headers, the readable body, and image attachments as extra pages. */
export async function parseEml(raw: Buffer): Promise<ParsedEmail> {
  const m = await simpleParser(raw);
  const text = (m.text?.trim() || (typeof m.html === "string" ? htmlToText(m.html) : "")).slice(0, MAX_TEXT);
  const images: ParsedEmail["images"] = [];
  const notes: string[] = [];
  for (const a of m.attachments) {
    if (/^image\/(jpeg|png|webp|gif|tiff)$/.test(a.contentType) && a.contentDisposition !== "inline") images.push({ data: a.content, label: a.filename ?? "Attachment" });
    else if (a.contentDisposition !== "inline") notes.push(`The attachment "${a.filename ?? a.contentType}" was not read. Open it yourself, or send a photo or screenshot of it.`);
  }
  return {
    email: { from: addr(m.from), to: addr(m.to), subject: m.subject ?? "", date: m.date ? m.date.toISOString().slice(0, 10) : null, text },
    images,
    notes,
  };
}

/**
 * Pasted email text. If it starts with headers (From:, Subject:, Date:, To:), use them;
 * otherwise the whole paste is the body.
 */
export function parsePasted(paste: string): EmailInput {
  const text = paste.replace(/\r\n/g, "\n").slice(0, MAX_TEXT);
  const head: Record<string, string> = {};
  const lines = text.split("\n");
  let i = 0;
  for (; i < Math.min(lines.length, 12); i++) {
    const h = lines[i].match(/^(From|To|Subject|Date|Von|An|Betreff|Datum|Feladó|Címzett|Tárgy|Dátum)\s*:\s*(.*)$/i);
    if (!h) break;
    const key = { von: "from", feladó: "from", an: "to", címzett: "to", betreff: "subject", tárgy: "subject", datum: "date", dátum: "date" }[h[1].toLowerCase()] ?? h[1].toLowerCase();
    head[key] = h[2].trim();
  }
  const body = (i > 0 ? lines.slice(i).join("\n") : text).trim();
  return { from: head.from ?? "", to: head.to ?? "", subject: head.subject ?? "", date: head.date ?? null, text: body };
}
