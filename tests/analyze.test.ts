import { describe, expect, it } from "vitest";
import { analyze, estimateTokens, withoutErrors } from "../lib/analyze";

const line = (value: unknown) => JSON.stringify(value);
const messages = (...pairs: [string, string][]) => ({ messages: pairs.map(([role, content]) => ({ role, content })) });
const issues = (text: string) => analyze(text).examples.flatMap((e) => e.issues.map((i) => `${i.line} ${i.severity}: ${i.message}`));

describe("a clean OpenAI-style dataset", () => {
  const text = [
    line(messages(["system", "You are terse."], ["user", "2+2?"], ["assistant", "4"])),
    "",
    line(messages(["user", "Capital of France?"], ["assistant", "Paris"])),
  ].join("\n");
  const { examples, summary } = analyze(text);

  it("has no issues", () => {
    expect(issues(text)).toEqual([]);
    expect(summary).toMatchObject({ examples: 2, errors: 0, warnings: 0, chatMode: true, examplesWithErrors: 0 });
  });

  it("detects formats, counts roles and estimates size", () => {
    expect(summary.formats).toEqual({ openai: 1, anthropic: 0, chat: 1, other: 0 });
    expect(summary.roles).toEqual({ system: 1, user: 2, assistant: 2 });
    expect(examples[1].line).toBe(3);
    expect(examples[0].tokens).toBe(estimateTokens(examples[0].messages));
    expect(summary.tokens.max).toBeGreaterThan(0);
  });
});

describe("problems a fine-tuning upload would reject", () => {
  it("reports bad JSON with its line and keeps going", () => {
    const text = [line(messages(["user", "a"], ["assistant", "b"])), "{not json", line(messages(["user", "c"], ["assistant", "d"]))].join("\n");
    const found = issues(text);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^2 error: not valid JSON/);
  });

  it("needs an assistant message and known roles", () => {
    expect(issues(line(messages(["user", "hello"])))).toEqual(["1 error: no assistant message, so there is nothing to learn from"]);
    expect(issues(line(messages(["user", "hi"], ["bot", "hey"], ["assistant", "ok"])))).toContain('1 error: message 2 has an unknown role "bot"');
  });

  it("checks messages and content", () => {
    expect(issues(line({ messages: [] }))).toEqual(['1 error: "messages" is empty']);
    expect(issues(line({ messages: [{ content: "x" }, { role: "assistant", content: "y" }] }))).toEqual(["1 error: message 1 has no role"]);
    expect(issues(line({ messages: [{ role: "user" }, { role: "assistant", content: "y" }] }))).toEqual(["1 error: message 1 has no content"]);
    expect(issues(line({ messages: ["hi", { role: "assistant", content: "y" }] }))).toEqual(["1 error: message 1 is not an object"]);
    expect(issues(line({ messages: [{ role: "user", content: "q" }, { role: "assistant", content: "a", weight: 2 }] }))).toEqual([
      "1 error: message 2: weight must be 0 or 1",
    ]);
  });

  it("checks tool calls and tool results", () => {
    const good = {
      messages: [
        { role: "user", content: "Weather in Paris?" },
        { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "weather", arguments: '{"city":"Paris"}' } }] },
        { role: "tool", tool_call_id: "c1", content: "18C" },
        { role: "assistant", content: "18 degrees." },
      ],
    };
    expect(issues(line(good))).toEqual([]);
    const { examples } = analyze(line(good));
    expect(examples[0].messages[1].toolCalls).toEqual(['weather({"city":"Paris"})']);

    const bad = structuredClone(good);
    bad.messages[1].tool_calls![0].function.arguments = "{city: Paris";
    bad.messages[2].tool_call_id = "c9";
    expect(issues(line(bad))).toEqual([
      "1 error: message 2, tool call 1: arguments are not valid JSON",
      '1 warning: message 3: tool_call_id "c9" matches no earlier tool call',
    ]);

    const noId = { messages: [{ role: "user", content: "x" }, { role: "tool", content: "y" }, { role: "assistant", content: "z" }] };
    expect(issues(line(noId))).toContain("1 error: message 2: a tool message needs a tool_call_id");
    const userCalls = { messages: [{ role: "user", content: "x", tool_calls: [] }, { role: "assistant", content: "z" }] };
    expect(issues(line(userCalls))).toContain("1 error: message 1: only assistant messages can have tool_calls");
  });
});

describe("warnings worth a look", () => {
  it("flags examples that end on a user turn, repeated roles and late system prompts", () => {
    const found = issues(line(messages(["user", "a"], ["assistant", "b"], ["system", "late"], ["user", "c"], ["user", "d"])));
    expect(found).toEqual([
      "1 warning: ends after the last assistant message; the messages after it are not learned from",
      "1 warning: message 3: a system message after the conversation has started",
      "1 warning: messages 4 and 5 are both from the user",
    ]);
  });

  it("flags empty messages, duplicates and oversized examples", () => {
    const example = line(messages(["user", "   "], ["assistant", "ok"]));
    expect(issues([example, example].join("\n"))).toEqual([
      "1 warning: message 1 is empty",
      "2 warning: message 1 is empty",
      "2 warning: same conversation as line 1",
    ]);
    const long = line(messages(["user", "x".repeat(400)], ["assistant", "y"]));
    const { summary, examples } = analyze(long, { maxTokens: 50 });
    expect(examples[0].issues[0].message).toBe("about 109 tokens, above the limit of 50");
    expect(summary.tokens.overLimit).toBe(1);
  });
});

describe("Anthropic-style examples", () => {
  const good = {
    system: "Be brief.",
    messages: [
      { role: "user", content: [{ type: "text", text: "Hi" }] },
      { role: "assistant", content: "Hello." },
    ],
  };

  it("reads the top-level system prompt and content blocks", () => {
    const { examples, summary } = analyze(line(good));
    expect(summary.formats.anthropic).toBe(1);
    expect(examples[0].system).toBe("Be brief.");
    expect(examples[0].messages.map((m) => m.text)).toEqual(["Hi", "Hello."]);
    expect(examples[0].issues).toEqual([]);
  });

  it("rejects a system message inside messages", () => {
    const bad = { system: "x", messages: [{ role: "system", content: "y" }, ...good.messages] };
    expect(issues(line(bad))[0]).toBe(
      '1 error: message 1: in this format the system prompt goes in the top-level "system" field, not in messages',
    );
  });

  it("wants the conversation to start with the user", () => {
    const bad = { system: "x", messages: [{ role: "assistant", content: "a" }, { role: "user", content: "b" }, { role: "assistant", content: "c" }] };
    expect(issues(line(bad))).toContain("1 warning: the first message should be from the user");
  });
});

describe("other JSONL files", () => {
  it("does not apply chat checks to files that are not chat datasets", () => {
    const text = [line({ id: 1, score: 0.4 }), line({ id: 2, score: 0.9 }), line([1, 2])].join("\n");
    const { summary } = analyze(text);
    expect(summary).toMatchObject({ chatMode: false, errors: 0, warnings: 0, examples: 3 });
    expect(summary.formats.other).toBe(3);
  });

  it("flags the odd line out in a chat dataset", () => {
    const text = [line(messages(["user", "a"], ["assistant", "b"])), line(messages(["user", "c"], ["assistant", "d"])), line({ prompt: "e", completion: "f" })].join("\n");
    expect(issues(text)).toEqual(['3 error: no "messages" list']);
  });

  it("handles empty input and Windows line endings", () => {
    expect(analyze("").summary).toMatchObject({ examples: 0, lines: 0, chatMode: false });
    const crlf = [line(messages(["user", "a"], ["assistant", "b"])), line(messages(["user", "c"], ["assistant", "d"]))].join("\r\n") + "\r\n";
    const { summary } = analyze(crlf);
    expect(summary).toMatchObject({ examples: 2, lines: 2, errors: 0 });
  });
});

describe("withoutErrors", () => {
  it("keeps the original lines of examples without errors, warnings included", () => {
    const ok = line(messages(["user", "a"], ["assistant", "b"]));
    const warned = line(messages(["user", "a"], ["assistant", "b"], ["user", "c"]));
    const broken = line(messages(["user", "only"]));
    const { examples } = analyze([ok, broken, "{oops", warned].join("\n"));
    expect(withoutErrors(examples)).toBe(`${ok}\n${warned}\n`);
    expect(withoutErrors([])).toBe("");
  });
});
