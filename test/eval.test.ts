// Checks the judge itself, without the model: a good solution passes and no work fails.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { autoApprove, tasks } from "../eval/tasks.ts";

const [fix, script, describe] = tasks;

async function folder(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "agent-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
}

test("each check fails before the work and passes after it", async () => {
  const fixed = { ...fix.files, "sum.js": fix.files["sum.js"].replace("let i = 1", "let i = 0") };
  const squares = { "squares.js": "for (let i = 1; i <= 10; i++) console.log(i * i);\n" };
  const answer =
    "chargeCustomer 410, rankResults 275, storeChunk 8,192, queueMessage 130, refreshToken 3600, buildSummary 57";
  for (const [task, before, after, said] of [
    [fix, fix.files, fixed, ""],
    [script, {}, squares, ""],
    [describe, describe.files, describe.files, answer],
  ] as const) {
    const [start, end] = [await folder(before), await folder(after)];
    assert.equal(task.passed(start, ""), false, `${task.name} passed with no work`);
    assert.equal(task.passed(end, said), true, `${task.name} rejected a good solution`);
    await Promise.all([start, end].map((dir) => rm(dir, { recursive: true })));
  }
});

test("approves only changes inside the folder and the task's commands", async () => {
  const dir = await folder(fix.files);
  const approve = autoApprove(fix, dir);
  assert.equal(await approve("edit_file", { path: join(dir, "sum.js") }), true);
  assert.equal(await approve("run_command", { command: "node total.js" }), true);
  for (const [name, input] of [
    ["run_command", { command: "node total.js && rm -rf ~" }],
    ["edit_file", { path: join(dir, "../x") }],
    ["write_file", { path: join(dir, ".env") }],
    ["read_file", { path: "/etc/passwd" }],
  ] as const) {
    assert.equal(await approve(name, input), false, JSON.stringify(input));
  }
  await rm(dir, { recursive: true });
});
