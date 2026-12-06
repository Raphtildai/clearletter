import type { CheckedFact } from "../shared/schema.js";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** An .ics calendar file with one all-day event per dated deadline, with a reminder two days before. */
export function deadlinesToIcs(facts: CheckedFact[], title: string): string | null {
  const dated = facts.filter((f) => f.kind === "deadline" && f.date && /^\d{4}-\d{2}-\d{2}$/.test(f.date));
  if (!dated.length) return null;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Clearletter//EN", "CALSCALE:GREGORIAN"];
  for (const f of dated) {
    const d = f.date!.replace(/-/g, "");
    const next = new Date(f.date! + "T00:00:00Z");
    next.setUTCDate(next.getUTCDate() + 1);
    const end = next.toISOString().slice(0, 10).replace(/-/g, "");
    const warn = f.check.status === "verified" ? "" : "\n\nCheck this date on the letter: Clearletter could not fully verify it.";
    lines.push(
      "BEGIN:VEVENT",
      `UID:${d}-${f.id}-${Math.random().toString(36).slice(2)}@clearletter`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${esc(`${f.label}: ${title}`)}`,
      `DESCRIPTION:${esc(`${f.explanation}\n\nFrom the letter: "${f.quote}"${warn}`)}`,
      "BEGIN:VALARM",
      "TRIGGER:-P2D",
      "ACTION:DISPLAY",
      `DESCRIPTION:${esc(f.label)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function download(name: string, text: string, type = "text/calendar") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
