import assert from "node:assert/strict";
import { test } from "node:test";
import { describeCall, summarizeCall } from "../src/display.ts";

test("control characters are shown, not obeyed", () => {
  const input = { command: "rm -rf build\r\x1b[2Kls" };
  for (const shown of [summarizeCall("run_command", input), describeCall("run_command", input)]) {
    assert.match(shown, /rm -rf build\\u000d\\u001b\[2Kls/);
  }
});
