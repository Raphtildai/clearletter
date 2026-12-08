import { useEffect, useRef, useState } from "react";
import type { AnalyzeResponse, CheckedFact, Page, VerifyStatus } from "../shared/schema.js";
import { deadlinesToIcs, download } from "./ics.js";

const SAMPLES = [
  { file: "hu-missing-documents.png", label: "Immigration: missing documents", lang: "Hungarian" },
  { file: "hu-payment-reminder.png", label: "Utility: payment reminder", lang: "Hungarian" },
  { file: "de-rent-increase.png", label: "Landlord: rent increase", lang: "German" },
  { file: "en-tuition-overdue.png", label: "University: tuition overdue", lang: "English" },
  { file: "hu-water-outage.png", label: "Building: water outage", lang: "Hungarian" },
  { file: "hu-payment-reminder-photo.png", label: "Bad photo: tilted, blurry, dim", lang: "Hungarian" },
];

const SAMPLE_EMAIL = { file: "de-meter-reading.eml", label: "Email: meter reading request", lang: "German" };
const MAX_PAGES = 6;

const STEPS = ["Reading the pages (OCR)…", "Asking Claude what it means…", "Checking every fact against the original…"];

interface Pending {
  id: number;
  file: File;
  url: string | null; // preview for images; null for .eml
}
let nextId = 1;
const isEml = (f: File) => f.type === "message/rfc822" || /\.eml$/i.test(f.name);

type State =
  | { kind: "idle" }
  | { kind: "loading"; preview: string | null; step: number }
  | { kind: "done"; data: AnalyzeResponse }
  | { kind: "error"; message: string };

export function App() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [language, setLanguage] = useState("English");
  const [languages, setLanguages] = useState<string[]>(["English"]);
  const [hover, setHover] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [pasted, setPasted] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  function addFiles(list: FileList | File[]) {
    const files = [...list];
    setPending((cur) => {
      const next = [...cur];
      for (const f of files) {
        if (isEml(f) && next.some((p) => isEml(p.file))) {
          setNotice("One email at a time: the first one is kept.");
          continue;
        }
        if (!isEml(f) && next.filter((p) => !isEml(p.file)).length >= MAX_PAGES) {
          setNotice(`At most ${MAX_PAGES} pages at a time.`);
          break;
        }
        next.push({ id: nextId++, file: f, url: isEml(f) ? null : URL.createObjectURL(f) });
      }
      return next;
    });
  }
  const move = (id: number, d: -1 | 1) =>
    setPending((cur) => {
      const i = cur.findIndex((p) => p.id === id);
      const j = i + d;
      if (j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const remove = (id: number) => setPending((cur) => cur.filter((p) => p.id !== id));

  useEffect(() => {
    fetch("/api/languages").then((r) => r.json()).then(setLanguages).catch(() => {});
  }, []);

  async function analyze(files: File[], text = "") {
    const preview = files.find((f) => !isEml(f));
    setNotice(null);
    setState({ kind: "loading", preview: preview ? URL.createObjectURL(preview) : null, step: 0 });
    const timer = setInterval(
      () => setState((s) => (s.kind === "loading" ? { ...s, step: Math.min(s.step + 1, STEPS.length - 1) } : s)),
      6000 + 2500 * files.length,
    );
    try {
      const body = new FormData();
      files.forEach((f) => body.append("files", f, f.name || "page"));
      if (text.trim()) body.append("text", text);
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
    analyze([new File([blob], file, { type: file.endsWith(".eml") ? "message/rfc822" : blob.type })]);
  }

  const busy = state.kind === "loading";
  const ready = pending.length > 0 || pasted.trim().length > 0;
  const pageCount = pending.filter((p) => !isEml(p.file)).length;

  return (
    <div className="page">
      <header>
        <h1>Clearletter</h1>
        <p className="tagline">
          Photograph an official letter in any language, page by page, or bring the email it came in. See what it says,
          what to do and by when, with every fact checked against the original.
        </p>
      </header>

      {state.kind !== "done" && (
        <section className="intake">
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!busy) addFiles(e.dataTransfer.files);
            }}
          >
            <input
              type="file"
              accept="image/*,.eml,message/rfc822"
              multiple
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
              disabled={busy}
            />
            <strong>{pending.length ? "Add another page" : "Take photos or choose images"}</strong>
            <span>One photo per page, up to {MAX_PAGES} pages · or an email saved as .eml · nothing is stored</span>
          </label>

          {pending.length > 0 && (
            <ol className="pending">
              {pending.map((p, i) => (
                <li key={p.id}>
                  {p.url ? <img src={p.url} alt="" /> : <span className="eml-icon">✉</span>}
                  <span className="pname">
                    {p.url ? `Page ${pending.slice(0, i + 1).filter((x) => x.url).length}` : "Email"}
                    <small>{p.file.name}</small>
                  </span>
                  <span className="pbtns">
                    <button className="secondary icon" onClick={() => move(p.id, -1)} disabled={busy || i === 0} aria-label="Move up">↑</button>
                    <button className="secondary icon" onClick={() => move(p.id, 1)} disabled={busy || i === pending.length - 1} aria-label="Move down">↓</button>
                    <button className="secondary icon" onClick={() => remove(p.id)} disabled={busy} aria-label="Remove">✕</button>
                  </span>
                </li>
              ))}
            </ol>
          )}

          <div className="paste">
            {!pasteOpen ? (
              <button className="linkish" onClick={() => setPasteOpen(true)} disabled={busy}>
                Got it by email? Paste the email text
              </button>
            ) : (
              <>
                <label htmlFor="paste">Email text <span className="muted small">(include the From, Subject and Date lines if you can)</span></label>
                <textarea
                  id="paste"
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={"From: Hausverwaltung …\nSubject: …\nDate: …\n\nSehr geehrte …"}
                  disabled={busy}
                  rows={8}
                />
              </>
            )}
          </div>

          {notice && <p className="error">{notice}</p>}
          {ready && (
            <button className="go" onClick={() => analyze(pending.map((p) => p.file), pasted)} disabled={busy}>
              Explain {pageCount > 1 ? `these ${pageCount} pages` : pasted.trim() || pending.some((p) => !p.url) ? (pageCount ? "the email and its attachment" : "this email") : "this letter"}
            </button>
          )}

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
                <button key={s.file} onClick={() => trySample(s.file)} disabled={busy}>
                  <img src={`/samples/${s.file}`} alt="" loading="lazy" />
                  <span>{s.label}</span>
                  <small>{s.lang}</small>
                </button>
              ))}
              <button onClick={() => trySample(SAMPLE_EMAIL.file)} disabled={busy}>
                <span className="eml-sample">✉<small>Von: Hausverwaltung Muster GmbH</small></span>
                <span>{SAMPLE_EMAIL.label}</span>
                <small>{SAMPLE_EMAIL.lang}</small>
              </button>
            </div>
          </div>
          {state.kind === "loading" && (
            <div className="loading">
              {state.preview ? <img src={state.preview} alt="Your letter" /> : <span className="eml-icon big">✉</span>}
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
        <Result
          data={state.data}
          hover={hover}
          setHover={setHover}
          onReset={() => {
            setPending([]);
            setPasted("");
            setPasteOpen(false);
            setState({ kind: "idle" });
          }}
        />
      )}

      <footer>
        Clearletter explains letters; it is not legal advice. Facts marked <em>Not found in the original</em> could not be found
        in the letter or email. Always check dates and amounts in the original.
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
  verified: "✓ Found in the original",
  partial: "◐ Partly found",
  unverified: "✗ Not found in the original",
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
        <p>This does not look like an official letter, notice, bill or email. Try photos that are flat and well lit, one per page.</p>
        <button onClick={onReset}>Try another</button>
      </section>
    );

  return (
    <section className="result">
      <div className="doc">
        {data.pages.map((p, idx) => (
          <PageView key={idx} page={p} idx={idx} many={data.pages.length > 1} facts={a.facts} hover={hover} setHover={setHover} factRefs={factRefs} />
        ))}
        <p className="muted small">
          Highlights show where each fact was found.
          {data.ocr.wordCount > 0 && ` Read by OCR: ${data.ocr.wordCount} words, mean confidence ${data.ocr.meanConfidence}%.`}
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
            {counts.verified ?? 0} found in the original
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
          {data.model} · {data.pages.length} {data.pages.length === 1 ? "page" : "pages"} · OCR {(data.timings.ocrMs / 1000).toFixed(1)}s · model {(data.timings.modelMs / 1000).toFixed(1)}s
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
      onClick={() => document.querySelector(`[data-fact="${f.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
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

function PageView({
  page,
  idx,
  many,
  facts,
  hover,
  setHover,
  factRefs,
}: {
  page: Page;
  idx: number;
  many: boolean;
  facts: CheckedFact[];
  hover: string | null;
  setHover: (id: string | null) => void;
  factRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
}) {
  const goTo = (id: string) => factRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "center" });
  if (page.kind === "email") return <EmailView page={page} idx={idx} facts={facts} hover={hover} setHover={setHover} goTo={goTo} />;
  return (
    <figure className="page-fig">
      {many && <figcaption>{page.label}</figcaption>}
      <div className="doc-inner">
        <img src={page.dataUrl} alt={page.label} />
        <svg viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none">
          {facts.flatMap((f) =>
            f.check.boxes
              .filter((b) => (b.page ?? 0) === idx)
              .map((b, i) => (
                <rect
                  key={f.id + i}
                  data-fact={i === 0 ? f.id : undefined}
                  x={b.x - 4}
                  y={b.y - 3}
                  width={b.w + 8}
                  height={b.h + 6}
                  rx={4}
                  className={`hl ${f.check.status} ${hover === f.id ? "active" : ""}`}
                  onMouseEnter={() => setHover(f.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => goTo(f.id)}
                />
              )),
          )}
        </svg>
      </div>
    </figure>
  );
}

/** The email as text, with the quoted words of each fact highlighted in place. */
function EmailView({
  page,
  idx,
  facts,
  hover,
  setHover,
  goTo,
}: {
  page: Extract<Page, { kind: "email" }>;
  idx: number;
  facts: CheckedFact[];
  hover: string | null;
  setHover: (id: string | null) => void;
  goTo: (id: string) => void;
}) {
  const spans = facts
    .flatMap((f) => f.check.spans.filter((s) => s.page === idx).map((s) => ({ ...s, f })))
    .sort((a, b) => a.start - b.start);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  const seen = new Set<string>();
  for (const s of spans) {
    if (s.start < pos) continue; // overlapping quotes: keep the first
    parts.push(page.text.slice(pos, s.start));
    const first = !seen.has(s.f.id);
    seen.add(s.f.id);
    parts.push(
      <mark
        key={`${s.f.id}-${s.start}`}
        data-fact={first ? s.f.id : undefined}
        className={`hl-text ${s.f.check.status} ${hover === s.f.id ? "active" : ""}`}
        onMouseEnter={() => setHover(s.f.id)}
        onMouseLeave={() => setHover(null)}
        onClick={() => goTo(s.f.id)}
      >
        {page.text.slice(s.start, s.end)}
      </mark>,
    );
    pos = s.end;
  }
  parts.push(page.text.slice(pos));
  return (
    <figure className="page-fig">
      <div className="email">
        <dl>
          {page.from && (<><dt>From</dt><dd>{page.from}</dd></>)}
          {page.to && (<><dt>To</dt><dd>{page.to}</dd></>)}
          {page.date && (<><dt>Date</dt><dd>{page.date}</dd></>)}
        </dl>
        {page.subject && <h3>{page.subject}</h3>}
        <div className="email-body">{parts}</div>
      </div>
    </figure>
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
