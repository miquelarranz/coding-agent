import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { executeTool, tools } from "../src/tools.ts";

let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "agent-"));
  await writeFile(join(dir, "hello.txt"), "hello from disk\n");
});
after(() => rm(dir, { recursive: true }));

test("declares read_file with a required string path", () => {
  const tool = tools.find((t) => t.name === "read_file");
  assert.ok(tool, "no read_file in tools");
  assert.ok(tool.description, "Claude needs a description to choose the tool");
  assert.deepEqual(tool.input_schema.required, ["path"]);
  assert.equal((tool.input_schema.properties as any).path.type, "string");
});

test("reads a file", async () => {
  const result = await executeTool("read_file", { path: join(dir, "hello.txt") });
  assert.equal(result.content, "hello from disk\n");
  assert.ok(!result.isError);
});

test("reports a missing file as an error", async () => {
  const result = await executeTool("read_file", { path: join(dir, "nope.txt") });
  assert.equal(result.isError, true);
  assert.match(result.content, /nope\.txt/);
});

test("reports bad input as an error", async () => {
  assert.equal((await executeTool("read_file", {})).isError, true);
  assert.equal((await executeTool("read_file", { path: 42 })).isError, true);
});

test("reports an unknown tool as an error", async () => {
  assert.equal((await executeTool("launch_rocket", {})).isError, true);
});

test("writes a file, creating folders", async () => {
  const path = join(dir, "sub", "new.txt");
  assert.ok(!(await executeTool("write_file", { path, content: "one two two" })).isError);
  assert.equal(await readFile(path, "utf8"), "one two two");
});

test("edits only text that appears exactly once", async () => {
  const path = join(dir, "edit.txt");
  await writeFile(path, "one two two");
  for (const old_text of ["two", "three", ""]) {
    assert.equal((await executeTool("edit_file", { path, old_text, new_text: "x" })).isError, true);
  }
  assert.ok(!(await executeTool("edit_file", { path, old_text: "one", new_text: "$&" })).isError);
  assert.equal(await readFile(path, "utf8"), "$& two two");
});

test("returns a command's output and exit code", async () => {
  assert.deepEqual(await executeTool("run_command", { command: "echo hi" }), { content: "hi", isError: false });
  const failed = await executeTool("run_command", { command: "echo oops >&2; exit 3" });
  assert.equal(failed.isError, true);
  assert.match(failed.content, /oops[\s\S]*exit code 3/);
});

test("stops a command that runs too long, children included", async () => {
  const started = Date.now();
  const result = await executeTool("run_command", { command: "sleep 30; echo late" }, 200);
  assert.match(result.content, /stopped after/);
  assert.ok(Date.now() - started < 5000);
});
