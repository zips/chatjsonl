// A small dataset with one of each kind of problem, for the "Try a sample" button.
const rows: unknown[] = [
  {
    messages: [
      { role: "system", content: "You are a support assistant for Acme Cloud. Answer in two sentences at most." },
      { role: "user", content: "How do I reset my password?" },
      { role: "assistant", content: "Open Settings, then Security, and choose Reset password. You will get a link by email." },
    ],
  },
  {
    messages: [
      { role: "user", content: "What's the weather in Paris?" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "call_1", type: "function", function: { name: "get_weather", arguments: '{"city": "Paris"}' } }],
      },
      { role: "tool", tool_call_id: "call_1", content: '{"temp_c": 18, "sky": "cloudy"}' },
      { role: "assistant", content: "It is 18 degrees and cloudy in Paris." },
    ],
  },
  { messages: [{ role: "user", content: "Can I export my data?" }] },
  {
    messages: [
      { role: "user", content: "Cancel my plan" },
      { role: "assistant", content: "I can help with that. Which plan?" },
      { role: "user", content: "The Pro plan" },
    ],
  },
  {
    messages: [
      { role: "user", content: "Look up order 1234" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "call_2", type: "function", function: { name: "find_order", arguments: "{order: 1234}" } }],
      },
      { role: "tool", tool_call_id: "call_2", content: "shipped" },
      { role: "assistant", content: "Order 1234 has shipped." },
    ],
  },
  {
    system: "You are a support assistant for Acme Cloud.",
    messages: [
      { role: "user", content: [{ type: "text", text: "Is there a free plan?" }] },
      { role: "assistant", content: "Yes. The free plan includes one project and 1 GB of storage." },
    ],
  },
  {
    messages: [
      { role: "system", content: "You are a support assistant for Acme Cloud. Answer in two sentences at most." },
      { role: "user", content: "How do I reset my password?" },
      { role: "assistant", content: "Open Settings, then Security, and choose Reset password. You will get a link by email." },
    ],
  },
];

export const SAMPLE = rows.map((r) => JSON.stringify(r)).join("\n") + '\n{"messages": [{"role": "user", "content": "unfinished line"\n';
