import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { htmlToText, parseEml, parsePasted } from "./email.js";

describe("email input", () => {
  it("parses the sample .eml", async () => {
    const p = await parseEml(fs.readFileSync("public/samples/de-meter-reading.eml"));
    expect(p.email.from).toContain("Hausverwaltung Muster GmbH");
    expect(p.email.subject).toContain("Ablesung");
    expect(p.email.date).toBe("2026-12-07");
    expect(p.email.text).toContain("bis spätestens 14.12.2026");
    expect(p.images).toHaveLength(0);
  });

  it("uses pasted headers when present, in German too", () => {
    const e = parsePasted("Von: Amt <a@b.example>\nBetreff: Bescheid\nDatum: 01.12.2026\n\nSehr geehrte Damen und Herren,\nText.");
    expect(e).toMatchObject({ from: "Amt <a@b.example>", subject: "Bescheid", date: "01.12.2026" });
    expect(e.text.startsWith("Sehr geehrte")).toBe(true);
  });

  it("treats a paste without headers as the body", () => {
    const e = parsePasted("Dear tenant,\nPlease pay by Friday.");
    expect(e.from).toBe("");
    expect(e.text).toBe("Dear tenant,\nPlease pay by Friday.");
  });

  it("turns HTML mail into readable text", () => {
    expect(htmlToText("<style>p{}</style><p>Pay&nbsp;by <b>Friday</b></p><p>Thanks</p>")).toBe("Pay by Friday\nThanks");
  });

  it("reads image attachments as pages and notes skipped files", async () => {
    const png = fs.readFileSync("public/samples/hu-water-outage.png").toString("base64");
    const raw = [
      "From: x@y.example", "Subject: Letter attached", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="B"', "",
      "--B", "Content-Type: text/plain", "", "See the attached letter.",
      "--B", "Content-Type: image/png", 'Content-Disposition: attachment; filename="letter.png"', "Content-Transfer-Encoding: base64", "", png,
      "--B", "Content-Type: application/pdf", 'Content-Disposition: attachment; filename="terms.pdf"', "Content-Transfer-Encoding: base64", "", "JVBERi0=",
      "--B--", "",
    ].join("\r\n");
    const p = await parseEml(Buffer.from(raw));
    expect(p.images.map((i) => i.label)).toEqual(["letter.png"]);
    expect(p.notes[0]).toContain("terms.pdf");
  });
});
