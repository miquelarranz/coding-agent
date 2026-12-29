import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { clearOldToolResults } from "../src/context.ts";

const long = "x".repeat(500);
const round = (id: string, content = long): Anthropic.MessageParam[] => [
  {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "", signature: "s" },
      { type: "tool_use", id, name: "read_file", input: { path: id } },
    ],
  },
  { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] },
];
const contents = (messages: Anthropic.MessageParam[]) =>
  messages.flatMap((m: any) => (m.role === "user" && Array.isArray(m.content) ? m.content.map((b: any) => b.content) : []));
const thinking = (messages: Anthropic.MessageParam[]) => JSON.stringify(messages).includes('"thinking"');

test("clears old long results, keeps the newest three and the request", () => {
  const messages = [{ role: "user", content: "go" } as const, ...["a", "b", "c", "d", "e"].flatMap((id) => round(id))];
  assert.deepEqual(clearOldToolResults(messages), ['["read_file",{"path":"a"}]', '["read_file",{"path":"b"}]']);
  assert.deepEqual(contents(messages).map((c) => c === long), [false, false, true, true, true]);
  assert.match(contents(messages)[0], /cleared/);
  assert.equal(messages[0].content, "go");
  assert.equal(thinking(messages), false);
  assert.deepEqual(clearOldToolResults(messages), []);
});

test("leaves the history untouched when there is nothing to clear", () => {
  const messages = ["a", "b", "c", "d"].flatMap((id) => round(id, "short"));
  assert.deepEqual(clearOldToolResults(messages), []);
  assert.equal(thinking(messages), true);
});

test("never clears results the model has not seen", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: ids.map((id) => ({ type: "tool_result", tool_use_id: id, content: long })) },
  ];
  assert.deepEqual(clearOldToolResults(messages), []);
});
