"use client";

import { useMemo, useRef, useState } from "react";
import { analyze, withoutErrors, type Example } from "../lib/analyze";
import { SAMPLE } from "../lib/sample";

const PAGE_SIZE = 25;
type Filter = "all" | "issues" | "errors";

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "warn" | "good" }) {
  return (
    <div className={`stat ${tone ?? ""}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function ExampleCard({ example }: { example: Example }) {
  const [showRaw, setShowRaw] = useState(false);
  const errors = example.issues.filter((i) => i.severity === "error").length;
  const warnings = example.issues.length - errors;
  return (
    <article className="example" id={`line-${example.line}`}>
      <header>
        <span className="line">Line {example.line}</span>
        {example.parsed && <span className="badge">{example.format === "other" ? "JSON" : example.format}</span>}
        {example.tokens > 0 && <span className="muted">~{example.tokens.toLocaleString("en-US")} tokens</span>}
        {errors > 0 && <span className="pill bad">{errors} error{errors > 1 ? "s" : ""}</span>}
        {warnings > 0 && <span className="pill warn">{warnings} warning{warnings > 1 ? "s" : ""}</span>}
        <button className="link" onClick={() => setShowRaw(!showRaw)}>
          {showRaw ? "Hide JSON" : "Show JSON"}
        </button>
      </header>
      {example.issues.length > 0 && (
        <ul className="issues">
          {example.issues.map((issue, i) => (
            <li key={i} className={issue.severity}>
              {issue.message}
            </li>
          ))}
        </ul>
      )}
      {showRaw || example.messages.length === 0 ? (
        <pre className="raw">{example.parsed ? JSON.stringify(example.value, null, 2) : example.raw}</pre>
      ) : (
        <div className="chat">
          {example.system && (
            <div className="bubble system">
              <div className="role">system</div>
              <div className="text">{example.system}</div>
            </div>
          )}
          {example.messages.map((m, i) => (
            <div key={i} className={`bubble ${m.role}`}>
              <div className="role">{m.role}</div>
              {m.text && <div className="text">{m.text}</div>}
              {m.toolCalls.map((call, j) => (
                <code key={j} className="call">
                  {call}
                </code>
              ))}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export default function Page() {
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [pasting, setPasting] = useState(false);
  const [maxTokens, setMaxTokens] = useState(16384);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const { examples, summary } = useMemo(() => analyze(text, { maxTokens }), [text, maxTokens]);

  const shown = useMemo(() => {
    if (focus !== null) return examples.filter((e) => e.line === focus);
    const q = query.trim().toLowerCase();
    return examples.filter((e) => {
      if (filter === "issues" && e.issues.length === 0) return false;
      if (filter === "errors" && !e.issues.some((i) => i.severity === "error")) return false;
      return q === "" || e.raw.toLowerCase().includes(q);
    });
  }, [examples, filter, query, focus]);

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const allIssues = useMemo(() => examples.flatMap((e) => e.issues), [examples]);

  function load(content: string, name: string) {
    setText(content);
    setSource(name);
    setPage(0);
    setFocus(null);
    setFilter("all");
    setQuery("");
  }

  async function openFile(file: File | undefined) {
    if (file) load(await file.text(), file.name);
  }

  function download() {
    const blob = new Blob([withoutErrors(examples)], { type: "application/jsonl" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (source.replace(/\.jsonl?$/i, "") || "dataset") + ".clean.jsonl";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main>
      <h1>chatjsonl</h1>
      <p className="lede">
        Open a JSONL file of chat examples, for fine-tuning or evals, and see every conversation and every problem in it.
        OpenAI and Anthropic formats. <strong>The file never leaves your browser.</strong>
      </p>

      <section
        className={`drop ${dragging ? "dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          openFile(e.dataTransfer.files[0]);
        }}
      >
        <p>Drop a .jsonl file here</p>
        <div className="actions">
          <button onClick={() => fileInput.current?.click()}>Choose a file</button>
          <button onClick={() => setPasting(!pasting)}>{pasting ? "Close paste box" : "Paste text"}</button>
          <button onClick={() => load(SAMPLE, "sample.jsonl")}>Try a sample</button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".jsonl,.json,.txt,application/json"
          hidden
          onChange={(e) => openFile(e.target.files?.[0])}
        />
        {pasting && (
          <textarea
            placeholder='{"messages": [{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello!"}]}'
            onChange={(e) => load(e.target.value, "pasted.jsonl")}
            rows={6}
          />
        )}
      </section>

      {summary.examples > 0 && (
        <>
          <section className="summary">
            <div className="summary-head">
              <h2>{source}</h2>
              <label>
                Flag examples above{" "}
                <input
                  type="number"
                  min={1}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(Math.max(1, Number(e.target.value) || 1))}
                />{" "}
                tokens
              </label>
            </div>
            <div className="stats">
              <Stat label="examples" value={summary.examples.toLocaleString("en-US")} />
              <Stat label="errors" value={summary.errors.toLocaleString("en-US")} tone={summary.errors ? "bad" : "good"} />
              <Stat label="warnings" value={summary.warnings.toLocaleString("en-US")} tone={summary.warnings ? "warn" : "good"} />
              {summary.chatMode && (
                <>
                  <Stat label="tokens, average" value={summary.tokens.mean.toLocaleString("en-US")} />
                  <Stat label="tokens, largest" value={summary.tokens.max.toLocaleString("en-US")} tone={summary.tokens.overLimit ? "warn" : undefined} />
                  <Stat label="tokens, total" value={summary.tokens.total.toLocaleString("en-US")} />
                </>
              )}
            </div>
            {summary.chatMode ? (
              <p className="muted">
                Formats:{" "}
                {Object.entries(summary.formats)
                  .filter(([, n]) => n > 0)
                  .map(([f, n]) => `${n} ${f === "chat" ? "plain user/assistant" : f}`)
                  .join(", ")}
                . Messages:{" "}
                {Object.entries(summary.roles)
                  .map(([r, n]) => `${n} ${r}`)
                  .join(", ")}
                . Token counts are estimates (about four characters per token).
              </p>
            ) : (
              <p className="muted">This does not look like a chat dataset, so it is shown as plain JSON records.</p>
            )}
            {summary.examplesWithErrors > 0 && (
              <button onClick={download}>
                Download the {(summary.examples - summary.examplesWithErrors).toLocaleString("en-US")} examples without errors
              </button>
            )}
          </section>

          {allIssues.length > 0 && (
            <section className="all-issues">
              <h2>Problems</h2>
              <ul>
                {allIssues.slice(0, 200).map((issue, i) => (
                  <li key={i} className={issue.severity}>
                    <button className="link" onClick={() => setFocus(issue.line)}>
                      Line {issue.line}
                    </button>{" "}
                    {issue.message}
                  </li>
                ))}
              </ul>
              {allIssues.length > 200 && <p className="muted">and {allIssues.length - 200} more. Use the filters below to see them all.</p>}
            </section>
          )}

          <section className="browser">
            <div className="toolbar">
              {focus !== null ? (
                <button onClick={() => setFocus(null)}>Show all examples</button>
              ) : (
                <>
                  <select value={filter} onChange={(e) => { setFilter(e.target.value as Filter); setPage(0); }}>
                    <option value="all">All examples</option>
                    <option value="issues">With problems</option>
                    <option value="errors">With errors</option>
                  </select>
                  <input
                    type="search"
                    placeholder="Search text"
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setPage(0); }}
                  />
                  <span className="muted">{shown.length.toLocaleString("en-US")} shown</span>
                </>
              )}
            </div>
            {shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((e) => (
              <ExampleCard key={e.line} example={e} />
            ))}
            {pages > 1 && focus === null && (
              <div className="pager">
                <button disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
                <span>
                  Page {current + 1} of {pages}
                </span>
                <button disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
              </div>
            )}
          </section>
        </>
      )}

      <footer>
        <a href="https://github.com/zips/chatjsonl">Source on GitHub</a> · MIT licence · Runs entirely in your browser
      </footer>
    </main>
  );
}
