// A fake client stands in for the API: no key, no network, no cost.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { MAX_ROUNDS, MODEL, runTurn } from "../src/agent.ts";

const thisFile = fileURLToPath(import.meta.url);
const text = (t: string) => ({ type: "text", text: t });
const call = (id: string, path: string) => ({ type: "tool_use", id, name: "read_file", input: { path } });
const usage = { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: null, output_tokens: 1 };
const reply = (stop_reason: string, ...content: object[]) => ({ role: "assistant", stop_reason, content, usage });

/** Returns the scripted replies in order and records each request. */
function fakeClient(...replies: object[]) {
  const requests: any[] = [];
  const create = async (params: unknown) => {
    requests.push(structuredClone(params));
    const next = replies.shift();
    assert.ok(next, "the loop called the API more often than expected");
    return next;
  };
  return { client: { messages: { create } } as unknown as Anthropic, requests };
}

test("returns the text of a plain answer and keeps the history", async () => {
  const { client, requests } = fakeClient(reply("end_turn", text("hi")));
  const messages: Anthropic.MessageParam[] = [];
  assert.equal(await runTurn(client, messages, "hello"), "hi");
  assert.equal(requests[0].model, MODEL);
  assert.ok(requests[0].tools.length > 0, "tools were not sent");
  assert.deepEqual(messages.map((m) => m.role), ["user", "assistant"]);
});

test("runs a tool and sends the result back", async () => {
  const first = reply("tool_use", { type: "thinking", thinking: "", signature: "s" }, call("t1", thisFile));
  const { client, requests } = fakeClient(first, reply("end_turn", text("done")));
  assert.equal(await runTurn(client, [], "read the test"), "done");

  const [, assistant, results] = requests[1].messages;
  assert.deepEqual(assistant.content, first.content, "send the whole content back, thinking included");
  assert.equal(results.role, "user");
  assert.equal(results.content[0].type, "tool_result");
  assert.equal(results.content[0].tool_use_id, "t1");
  assert.match(results.content[0].content, /fakeClient/);
});

test("answers parallel tool calls in one user message and flags failures", async () => {
  const { client, requests } = fakeClient(
    reply("tool_use", call("t1", thisFile), call("t2", "test/no-such-file")),
    reply("end_turn", text("done")),
  );
  await runTurn(client, [], "read both");
  const results = requests[1].messages.at(-1).content;
  assert.deepEqual(results.map((r: any) => r.tool_use_id), ["t1", "t2"]);
  assert.ok(!results[0].is_error);
  assert.equal(results[1].is_error, true);
});

for (const stop of ["max_tokens", "refusal"]) {
  test(`on ${stop}, throws and leaves no unanswered tool call`, async () => {
    const { client } = fakeClient(reply(stop, call("t1", thisFile)));
    const messages: Anthropic.MessageParam[] = [];
    await assert.rejects(runTurn(client, messages, "go"), new RegExp(stop));
    assert.deepEqual(messages.map((m) => m.role), ["user"]);
  });
}

const failing = () => reply("tool_use", call("t", "test/no-such-file"));
const working = () => reply("tool_use", call("t", thisFile));

test("asks the user after 3 failed rounds in a row", async () => {
  const { client, requests } = fakeClient(failing(), failing(), failing());
  assert.match(await runTurn(client, [], "go"), /failed 3 times/);
  assert.equal(requests.length, 3);
});

test("a success resets the failure count", async () => {
  const { client } = fakeClient(failing(), failing(), working(), failing(), failing(), reply("end_turn", text("done")));
  assert.equal(await runTurn(client, [], "go"), "done");
});

test("stops a model that never finishes", async () => {
  const { client, requests } = fakeClient(...Array.from({ length: MAX_ROUNDS }, working));
  assert.match(await runTurn(client, [], "go"), /Stopped after/);
  assert.equal(requests.length, MAX_ROUNDS);
});

const command = (cmd: string) => reply("tool_use", { type: "tool_use", id: "c", name: "run_command", input: { command: cmd } });

for (const [answer, expected, isError] of [[true, /ran/, false], [false, /declined/, true]] as const) {
  test(`a command ${answer ? "runs when allowed" : "does not run when declined"}`, async () => {
    const { client, requests } = fakeClient(command("echo ran"), reply("end_turn", text("done")));
    const asked: string[] = [];
    await runTurn(client, [], "go", { approve: async (name) => (asked.push(name), answer) });
    const [result] = requests[1].messages.at(-1).content;
    assert.deepEqual(asked, ["run_command"]);
    assert.match(result.content, expected);
    assert.equal(!!result.is_error, isError);
  });
}

test("declines when there is nobody to ask, and never asks to read", async () => {
  const { client, requests } = fakeClient(command("echo ran"), reply("end_turn", text("done")));
  await runTurn(client, [], "go");
  assert.match(requests[1].messages.at(-1).content[0].content, /declined/);

  const read = fakeClient(working(), reply("end_turn", text("done")));
  await runTurn(read.client, [], "go", { approve: async () => assert.fail("asked to read") });
});

test("reports the context size, cached tokens included", async () => {
  const { client } = fakeClient(reply("end_turn", text("hi")));
  const sizes: number[] = [];
  await runTurn(client, [], "hello", { onContext: (tokens) => sizes.push(tokens) });
  assert.deepEqual(sizes, [111]);
});

test("clears old results once the context passes 80% of the budget", async () => {
  const full = { ...working(), usage: { ...usage, input_tokens: 90_000 } };
  const { client, requests } = fakeClient(full, full, full, full, reply("end_turn", text("done")));
  const counts: number[] = [];
  await runTurn(client, [], "go", { onCleared: (n) => counts.push(n) });
  assert.deepEqual(counts, [1]);
  assert.match(requests[4].messages[2].content[0].content, /cleared/);
});

test("stops when the model keeps asking for what was cleared", async () => {
  const full = () => ({ ...working(), usage: { ...usage, input_tokens: 90_000 } });
  const { client, requests } = fakeClient(...Array.from({ length: 6 }, full));
  assert.match(await runTurn(client, [], "go"), /doesn't fit/);
  assert.equal(requests.length, 6);
});
