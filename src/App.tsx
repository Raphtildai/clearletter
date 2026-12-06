import { useEffect, useRef, useState } from "react";
import type { AnalyzeResponse, CheckedFact, VerifyStatus } from "../shared/schema.js";
import { deadlinesToIcs, download } from "./ics.js";

const SAMPLES = [
  { file: "hu-missing-documents.png", label: "Immigration: missing documents", lang: "Hungarian" },
  { file: "hu-payment-reminder.png", label: "Utility: payment reminder", lang: "Hungarian" },
  { file: "de-rent-increase.png", label: "Landlord: rent increase", lang: "German" },
  { file: "en-tuition-overdue.png", label: "University: tuition overdue", lang: "English" },
  { file: "hu-water-outage.png", label: "Building: water outage", lang: "Hungarian" },
  { file: "hu-payment-reminder-photo.png", label: "Bad photo: tilted, blurry, dim", lang: "Hungarian" },
];

const STEPS = ["Reading the page (OCR)…", "Asking Claude what it means…", "Checking every fact against the page…"];

type State =
  | { kind: "idle" }
  | { kind: "loading"; preview: string; step: number }
  | { kind: "done"; data: AnalyzeResponse }
  | { kind: "error"; message: string };

export function App() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [language, setLanguage] = useState("English");
  const [languages, setLanguages] = useState<string[]>(["English"]);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/languages").then((r) => r.json()).then(setLanguages).catch(() => {});
  }, []);

  async function analyze(blob: Blob) {
    const preview = URL.createObjectURL(blob);
    setState({ kind: "loading", preview, step: 0 });
    const timer = setInterval(
      () => setState((s) => (s.kind === "loading" ? { ...s, step: Math.min(s.step + 1, STEPS.length - 1) } : s)),
      6000,
    );
    try {
      const body = new FormData();
      body.append("file", blob, "letter");
      body.append("language", language);
      const res = await fetch("/api/analyze", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `Error ${res.status}`);
      setState({ kind: "done", data: json });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      clearInterval(timer);
    }
  }

  async function trySample(file: string) {
    const blob = await (await fetch(`/samples/${file}`)).blob();
    analyze(blob);
  }

  return (
    <div className="page">
      <header>
        <h1>Clearletter</h1>
        <p className="tagline">
          Photograph an official letter in any language. See what it says, what to do and by when, with every fact
          checked against the page.
        </p>
      </header>

      {state.kind !== "done" && (
        <section className="intake">
          <label className="drop">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => e.target.files?.[0] && analyze(e.target.files[0])}
              disabled={state.kind === "loading"}
            />
            <strong>Take a photo or choose an image</strong>
            <span>JPG, PNG or WebP · nothing is stored</span>
          </label>
          <div className="lang">
            Explain it in{" "}
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
          <div className="samples">
            <h2>Or try a sample letter</h2>
            <p className="muted">Fictional letters written for this demo; senders and people are made up.</p>
            <div className="sample-grid">
              {SAMPLES.map((s) => (
                <button key={s.file} onClick={() => trySample(s.file)} disabled={state.kind === "loading"}>
                  <img src={`/samples/${s.file}`} alt="" loading="lazy" />
                  <span>{s.label}</span>
                  <small>{s.lang}</small>
                </button>
              ))}
            </div>
          </div>
          {state.kind === "loading" && (
            <div className="loading">
              <img src={state.preview} alt="Your letter" />
              <ol>
                {STEPS.map((s, i) => (
                  <li key={s} className={i < state.step ? "done" : i === state.step ? "now" : ""}>
                    {s}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {state.kind === "error" && <p className="error">{state.message}</p>}
        </section>
      )}

      {state.kind === "done" && (
        <Result data={state.data} hover={hover} setHover={setHover} onReset={() => setState({ kind: "idle" })} />
      )}

      <footer>
        Clearletter explains letters; it is not legal advice. Facts marked <em>Not found on page</em> could not be found on the
        letter. Always check dates and amounts on the letter itself.
      </footer>
    </div>
  );
}

const URGENCY: Record<string, { text: string; cls: string }> = {
  act_now: { text: "Act now", cls: "now" },
  act_soon: { text: "Action needed", cls: "soon" },
  info_only: { text: "For information, no action needed", cls: "info" },
  unclear: { text: "Unclear, check with the sender", cls: "unclear" },
};

const BADGE: Record<VerifyStatus, string> = {
  verified: "✓ Found on page",
  partial: "◐ Partly found",
  unverified: "✗ Not found on page",
};

function Result({
  data,
  hover,
  setHover,
  onReset,
}: {
  data: AnalyzeResponse;
  hover: string | null;
  setHover: (id: string | null) => void;
  onReset: () => void;
}) {
  const a = data.analysis;
  const factRefs = useRef<Record<string, HTMLElement | null>>({});
  const ics = deadlinesToIcs(a.facts, a.document_type);
  const counts = a.facts.reduce((m, f) => ((m[f.check.status] = (m[f.check.status] ?? 0) + 1), m), {} as Record<string, number>);
  const factById = Object.fromEntries(a.facts.map((f) => [f.id, f]));

  if (!a.is_letter)
    return (
      <section className="result-empty">
        <p>This does not look like a letter, notice or bill. Try a photo of a single page, flat and well lit.</p>
        <button onClick={onReset}>Try another</button>
      </section>
    );

  return (
    <section className="result">
      <div className="doc">
        <div className="doc-inner">
          <img src={data.image.dataUrl} alt="Your letter" />
          <svg viewBox={`0 0 ${data.image.width} ${data.image.height}`} preserveAspectRatio="none">
            {a.facts.flatMap((f) =>
              f.check.boxes.map((b, i) => (
                <rect
                  key={f.id + i}
                  x={b.x - 4}
                  y={b.y - 3}
                  width={b.w + 8}
                  height={b.h + 6}
                  rx={4}
                  className={`hl ${f.check.status} ${hover === f.id ? "active" : ""}`}
                  onMouseEnter={() => setHover(f.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => factRefs.current[f.id]?.scrollIntoView({ behavior: "smooth", block: "center" })}
                />
              )),
            )}
          </svg>
        </div>
        <p className="muted small">
          Highlights show where each fact was found. Read by OCR: {data.ocr.wordCount} words, mean confidence{" "}
          {data.ocr.meanConfidence}%.
        </p>
      </div>

      <div className="explain">
        <div className={`urgency ${URGENCY[a.urgency].cls}`}>{URGENCY[a.urgency].text}</div>
        <h2>{a.document_type}</h2>
        <p className="muted">
          {a.sender ? `From ${a.sender} · ` : ""}
          {a.language}
          {a.readable !== "good" && ` · readability: ${a.readable}`}
        </p>
        <p className="summary">{a.summary}</p>

        {a.actions.length > 0 && (
          <>
            <h3>What to do</h3>
            <ol className="actions">
              {a.actions.map((s, i) => {
                const f = s.fact_id ? factById[s.fact_id] : undefined;
                return (
                  <li key={i}>
                    <label>
                      <input type="checkbox" /> {s.step}
                      {f && (
                        <span className="due" onMouseEnter={() => setHover(f.id)} onMouseLeave={() => setHover(null)}>
                          {f.date ?? f.value}
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ol>
          </>
        )}

        <h3>
          Key facts{" "}
          <span className="muted small">
            {counts.verified ?? 0} found on the page
            {counts.partial ? ` · ${counts.partial} partly` : ""}
            {counts.unverified ? ` · ${counts.unverified} not found` : ""}
          </span>
        </h3>
        <div className="facts">
          {a.facts.map((f) => (
            <FactCard
              key={f.id}
              f={f}
              active={hover === f.id}
              setHover={setHover}
              refCb={(el) => (factRefs.current[f.id] = el)}
            />
          ))}
        </div>

        <div className="buttons">
          {ics && <button onClick={() => download("deadlines.ics", ics)}>Add deadlines to calendar</button>}
          <button className="secondary" onClick={onReset}>
            Read another letter
          </button>
        </div>

        {a.questions.length > 0 && (
          <>
            <h3>Worth asking</h3>
            <ul>
              {a.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </>
        )}

        {a.reply && <Reply reply={a.reply} />}

        {a.caveats.length > 0 && (
          <div className="caveats">
            <h3>Could not be sure about</h3>
            <ul>
              {a.caveats.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="muted small">
          {data.model} · OCR {(data.timings.ocrMs / 1000).toFixed(1)}s · model {(data.timings.modelMs / 1000).toFixed(1)}s
        </p>
      </div>
    </section>
  );
}

function FactCard({
  f,
  active,
  setHover,
  refCb,
}: {
  f: CheckedFact;
  active: boolean;
  setHover: (id: string | null) => void;
  refCb: (el: HTMLElement | null) => void;
}) {
  return (
    <article
      ref={refCb}
      className={`fact ${f.check.status} ${active ? "active" : ""}`}
      onMouseEnter={() => setHover(f.id)}
      onMouseLeave={() => setHover(null)}
    >
      <div className="fact-head">
        <span className="label">{f.label}</span>
        <span className={`badge ${f.check.status}`} title={`Quote match ${Math.round(f.check.quoteScore * 100)}%`}>
          {BADGE[f.check.status]}
        </span>
      </div>
      <div className="value">{f.kind === "deadline" && f.date ? formatDate(f.date) : f.value}</div>
      <p>{f.explanation}</p>
      <blockquote>“{f.quote}”</blockquote>
      {f.check.note && <p className="note">{f.check.note}</p>}
    </article>
  );
}

function Reply({ reply }: { reply: { language: string; text: string } }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="reply">
      <h3>Draft reply ({reply.language})</h3>
      <pre>{reply.text}</pre>
      <button
        className="secondary"
        onClick={() => navigator.clipboard.writeText(reply.text).then(() => setCopied(true))}
      >
        {copied ? "Copied" : "Copy reply"}
      </button>
    </div>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso + "T12:00:00");
  return isNaN(+d) ? iso : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}
