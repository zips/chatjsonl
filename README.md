# chatjsonl

[![CI](https://github.com/zips/chatjsonl/actions/workflows/ci.yml/badge.svg)](https://github.com/zips/chatjsonl/actions/workflows/ci.yml)

Open a chat dataset and see every conversation and every problem in it, before you pay for a fine-tuning run.

**Use it: [zips.github.io/chatjsonl](https://zips.github.io/chatjsonl/)**

Fine-tuning and evaluation data lives in JSONL files that are hard to read and easy to get wrong: a cut-off line, a missing assistant turn, a tool call with broken JSON arguments, the same example twice. Uploads fail on some of these after you have waited in a queue, and others train quietly on bad data. chatjsonl reads the file in your browser, shows each example as a conversation and lists what is wrong with which line. Nothing is uploaded anywhere; the page has no server.

Built with Next.js and React, exported as a static site.

## What it checks

Errors, which make an example unusable or get the file rejected:

- A line that is not valid JSON, or not an object
- No `messages` list, an empty one, or a message without a role or content
- Unknown roles, or a system prompt inside `messages` in the Anthropic format (it belongs in the top-level `system` field)
- No assistant message, so nothing to learn from
- Tool calls without an id or function name, or with arguments that are not valid JSON
- A `tool` message without a `tool_call_id`, or tool calls on a non-assistant message
- A `weight` other than 0 or 1

Warnings, which are usually mistakes:

- The example continues after the last assistant message (those turns are not learned from)
- Two user or two assistant messages in a row, or a system message in the middle of a conversation
- Empty messages
- The same conversation twice
- Examples above a token limit you set (the estimate is about four characters per token)
- A `tool_call_id` that matches no earlier tool call

Formats: OpenAI-style chat (`system`, `developer`, `user`, `assistant`, `tool`, `tool_calls`, `weight`) and Anthropic-style (`system` at the top level, content blocks). A file that is not a chat dataset, such as eval results, is shown as plain JSON records without the chat checks.

When there are errors, **Download the examples without errors** saves a cleaned copy: the original lines of every example that has no errors, warnings included.

## Run it yourself

```bash
git clone https://github.com/zips/chatjsonl && cd chatjsonl
npm install
npm run dev        # http://localhost:3000
npm test           # the checks, with Vitest
npm run build      # static site in out/
```

The checks live in `lib/analyze.ts` as plain functions with no browser code, so you can use them in a script too.

## Limits

- Token counts are estimates. Use the model provider's tokenizer when you are close to a limit.
- The checks cover the structure of the data, not whether the answers are any good.
- Everything happens in the browser tab, so very large files (hundreds of megabytes) will be slow or run out of memory.
- Provider rules change. The checks follow the documented chat formats; the provider's own validation has the last word.

MIT licensed.
