// Read a JSONL file of chat examples and report what is wrong with it.
// Pure functions with no browser APIs, so they run in tests and in the page alike.

export type Severity = "error" | "warning";
export type Format = "openai" | "anthropic" | "chat" | "other";

export interface Issue {
  line: number;
  severity: Severity;
  message: string;
}

export interface Message {
  role: string;
  text: string;
  toolCalls: string[];
}

export interface Example {
  line: number;
  raw: string;
  value: unknown;
  parsed: boolean;
  format: Format;
  system: string | null;
  messages: Message[];
  tokens: number;
  issues: Issue[];
}

export interface Summary {
  lines: number;
  examples: number;
  chatMode: boolean;
  errors: number;
  warnings: number;
  examplesWithErrors: number;
  formats: Record<Format, number>;
  roles: Record<string, number>;
  tokens: { total: number; mean: number; max: number; overLimit: number };
}

export interface Options {
  /** Flag examples whose estimated size is above this many tokens. */
  maxTokens?: number;
}

const OPENAI_ROLES = new Set(["system", "developer", "user", "assistant", "tool"]);

/** A rough token count: about four characters per token, plus a few per message. */
export function estimateTokens(messages: Message[], system: string | null = null): number {
  let total = system ? Math.ceil(system.length / 4) + 4 : 0;
  for (const m of messages) total += Math.ceil(m.text.length / 4) + 4;
  return total;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The readable text of a content field: a string, or a list of parts with text. */
function contentText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const pieces: string[] = [];
    for (const part of content) {
      if (typeof part === "string") pieces.push(part);
      else if (isObject(part)) {
        if (typeof part.text === "string") pieces.push(part.text);
        else if (part.type === "image_url" || part.type === "image") pieces.push("[image]");
        else if (part.type === "tool_use") pieces.push(`[tool call ${String(part.name ?? "")}]`);
        else if (part.type === "tool_result") pieces.push(contentText(part.content) ?? "[tool result]");
      }
    }
    return pieces.join("\n");
  }
  return null;
}

function detectFormat(value: Record<string, unknown>): Format {
  if (!Array.isArray(value.messages)) return "other";
  if (typeof value.system === "string" || Array.isArray(value.system)) return "anthropic";
  for (const m of value.messages) {
    if (!isObject(m)) continue;
    if (m.role === "system" || m.role === "developer" || m.role === "tool" || "tool_calls" in m) return "openai";
    if (Array.isArray(m.content) && m.content.some((p) => isObject(p) && (p.type === "tool_use" || p.type === "tool_result"))) {
      return "anthropic";
    }
  }
  return "chat";
}

function checkChat(example: Example, value: Record<string, unknown>, add: (s: Severity, m: string) => void) {
  const raw = value.messages;
  if (!Array.isArray(raw)) {
    add("error", 'no "messages" list');
    return;
  }
  if (raw.length === 0) {
    add("error", '"messages" is empty');
    return;
  }
  const anthropic = example.format === "anthropic";
  const allowed = anthropic ? new Set(["user", "assistant"]) : OPENAI_ROLES;
  const toolCallIds = new Set<string>();

  raw.forEach((m, i) => {
    const where = `message ${i + 1}`;
    if (!isObject(m)) {
      add("error", `${where} is not an object`);
      return;
    }
    const role = m.role;
    if (typeof role !== "string") {
      add("error", `${where} has no role`);
      return;
    }
    if (!allowed.has(role)) {
      add(
        "error",
        anthropic && (role === "system" || role === "developer")
          ? `${where}: in this format the system prompt goes in the top-level "system" field, not in messages`
          : `${where} has an unknown role "${role}"`,
      );
    }
    const toolCalls: string[] = [];
    if ("tool_calls" in m) {
      if (role !== "assistant") add("error", `${where}: only assistant messages can have tool_calls`);
      if (!Array.isArray(m.tool_calls)) add("error", `${where}: tool_calls must be a list`);
      else
        m.tool_calls.forEach((call, j) => {
          const label = `${where}, tool call ${j + 1}`;
          if (!isObject(call) || !isObject(call.function)) {
            add("error", `${label} has no function`);
            return;
          }
          if (typeof call.id === "string") toolCallIds.add(call.id);
          else add("error", `${label} has no id`);
          const fn = call.function;
          if (typeof fn.name !== "string" || fn.name === "") add("error", `${label} has no function name`);
          if (typeof fn.arguments !== "string") add("error", `${label}: arguments must be a JSON string`);
          else {
            try {
              JSON.parse(fn.arguments);
            } catch {
              add("error", `${label}: arguments are not valid JSON`);
            }
          }
          toolCalls.push(`${String(fn.name ?? "?")}(${typeof fn.arguments === "string" ? fn.arguments : ""})`);
        });
    }
    if (role === "tool") {
      if (typeof m.tool_call_id !== "string") add("error", `${where}: a tool message needs a tool_call_id`);
      else if (!toolCallIds.has(m.tool_call_id)) add("warning", `${where}: tool_call_id "${m.tool_call_id}" matches no earlier tool call`);
    }
    if ("weight" in m && m.weight !== 0 && m.weight !== 1) add("error", `${where}: weight must be 0 or 1`);

    let text = contentText(m.content);
    if (text === null) {
      const callsInstead = role === "assistant" && toolCalls.length > 0 && (m.content === null || m.content === undefined);
      if (!callsInstead) add("error", `${where} has no content`);
      text = "";
    } else if (text.trim() === "" && toolCalls.length === 0) {
      add("warning", `${where} is empty`);
    }
    example.messages.push({ role, text, toolCalls });
  });

  const roles = example.messages.map((m) => m.role);
  if (!roles.includes("assistant")) add("error", "no assistant message, so there is nothing to learn from");
  else if (roles[roles.length - 1] !== "assistant") {
    add("warning", "ends after the last assistant message; the messages after it are not learned from");
  }
  const firstOther = roles.findIndex((r) => r !== "system" && r !== "developer");
  roles.forEach((r, i) => {
    if ((r === "system" || r === "developer") && firstOther !== -1 && i > firstOther) {
      add("warning", `message ${i + 1}: a ${r} message after the conversation has started`);
    }
  });
  for (let i = 1; i < roles.length; i++) {
    if ((roles[i] === "user" || roles[i] === "assistant") && roles[i] === roles[i - 1]) {
      add("warning", `messages ${i} and ${i + 1} are both from the ${roles[i]}`);
    }
  }
  if (anthropic && roles[0] !== undefined && roles[0] !== "user") add("warning", "the first message should be from the user");

  if (anthropic) {
    const system = contentText(value.system);
    if (value.system !== undefined && system === null) add("error", 'the "system" field must be text');
    example.system = system;
  }
}

/** Analyse a whole JSONL file. Blank lines are skipped and not counted as examples. */
export function analyze(text: string, options: Options = {}): { examples: Example[]; summary: Summary } {
  const maxTokens = options.maxTokens ?? 16384;
  const lines = text.split(/\r?\n/);
  const examples: Example[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim() === "") continue;
    const example: Example = {
      line: i + 1,
      raw,
      value: undefined,
      parsed: false,
      format: "other",
      system: null,
      messages: [],
      tokens: 0,
      issues: [],
    };
    try {
      example.value = JSON.parse(raw);
      example.parsed = true;
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      example.issues.push({ line: example.line, severity: "error", message: `not valid JSON: ${reason}` });
    }
    if (example.parsed) example.format = isObject(example.value) ? detectFormat(example.value) : "other";
    examples.push(example);
  }

  // Treat the file as a chat dataset when most readable lines hold a messages list.
  const readable = examples.filter((e) => e.parsed);
  const chatMode = readable.length > 0 && readable.filter((e) => e.format !== "other").length * 2 >= readable.length;

  const seen = new Map<string, number>();
  for (const example of examples) {
    const add = (severity: Severity, message: string) => example.issues.push({ line: example.line, severity, message });
    if (!example.parsed || !chatMode) continue;
    if (!isObject(example.value)) {
      add("error", "not a JSON object");
      continue;
    }
    checkChat(example, example.value, add);
    example.tokens = estimateTokens(example.messages, example.system);
    if (example.tokens > maxTokens) add("warning", `about ${example.tokens.toLocaleString("en-US")} tokens, above the limit of ${maxTokens.toLocaleString("en-US")}`);
    if (example.messages.length > 0) {
      const key = JSON.stringify([example.system, example.messages]);
      const first = seen.get(key);
      if (first !== undefined) add("warning", `same conversation as line ${first}`);
      else seen.set(key, example.line);
    }
  }

  const formats: Record<Format, number> = { openai: 0, anthropic: 0, chat: 0, other: 0 };
  const roles: Record<string, number> = {};
  let errors = 0;
  let warnings = 0;
  let examplesWithErrors = 0;
  let total = 0;
  let max = 0;
  let overLimit = 0;
  for (const e of examples) {
    if (e.parsed) formats[e.format]++;
    for (const m of e.messages) roles[m.role] = (roles[m.role] ?? 0) + 1;
    const errs = e.issues.filter((x) => x.severity === "error").length;
    errors += errs;
    warnings += e.issues.length - errs;
    if (errs > 0) examplesWithErrors++;
    total += e.tokens;
    max = Math.max(max, e.tokens);
    if (e.tokens > maxTokens) overLimit++;
  }
  const counted = examples.filter((e) => e.tokens > 0).length;
  return {
    examples,
    summary: {
      lines: lines.length - (lines[lines.length - 1] === "" ? 1 : 0),
      examples: examples.length,
      chatMode,
      errors,
      warnings,
      examplesWithErrors,
      formats,
      roles,
      tokens: { total, mean: counted ? Math.round(total / counted) : 0, max, overLimit },
    },
  };
}

/** The original lines of the examples that have no errors, as a JSONL file. */
export function withoutErrors(examples: Example[]): string {
  const kept = examples.filter((e) => !e.issues.some((i) => i.severity === "error")).map((e) => e.raw);
  return kept.length ? kept.join("\n") + "\n" : "";
}
