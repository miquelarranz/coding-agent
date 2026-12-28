import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { needsApproval, savedRules } from "../src/permissions.ts";

let base: string;
let root: string;
before(async () => {
  base = await mkdtemp(join(tmpdir(), "agent-"));
  root = join(base, "project");
  await mkdir(join(root, ".git"), { recursive: true });
  await writeFile(join(root, "app.js"), "");
  await writeFile(join(root, ".env"), "");
  await writeFile(join(base, "outside.txt"), "");
  await symlink(base, join(root, "way-out"));
  await symlink(join(base, "not-there"), join(root, "dangling"));
});
after(() => rm(base, { recursive: true }));

const asks = (name: string, path: string) => needsApproval(name, { path }, root);

test("reads inside the folder and creating new files are free", () => {
  assert.equal(asks("read_file", "app.js"), false);
  assert.equal(asks("write_file", "new/file.js"), false);
});

test("secrets, .git and anything outside the folder ask", () => {
  for (const path of [".env", ".git/config", "../outside.txt", join(base, "outside.txt"), "way-out/outside.txt"]) {
    assert.equal(asks("read_file", path), true, path);
  }
  for (const path of [".env.local", ".git/hooks/pre-commit", "../new.txt", "way-out/new.txt", "dangling"]) {
    assert.equal(asks("write_file", path), true, path);
  }
});

test("changing a file, running a command and unknown tools ask", () => {
  assert.equal(asks("write_file", "app.js"), true);
  assert.equal(asks("edit_file", "app.js"), true);
  assert.equal(needsApproval("run_command", { command: "ls" }, root), true);
  assert.equal(asks("launch_rocket", "app.js"), true);
});

test("saved rules persist, match exactly and stay with their project", () => {
  const file = join(base, "rules", "permissions.json");
  savedRules(root, file).add("run_command", { command: "npm test" });
  const rules = savedRules(root, file);
  assert.equal(rules.has("run_command", { command: "npm test" }), true);
  assert.equal(rules.has("run_command", { command: "npm test && rm -rf ." }), false);
  assert.equal(savedRules(base, file).has("run_command", { command: "npm test" }), false);
});
