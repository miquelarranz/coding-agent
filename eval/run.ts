// Run every task against the real model and compare the numbers.
// Usage: npm run eval            (3 runs per task)
//        npm run eval -- 1       (1 run per task)
//        npm run eval -- 6 describe --trace   (tasks matching a word, every tool call printed)
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { runTurn } from "../src/agent.ts";
import { summarizeCall } from "../src/display.ts";
import { autoApprove, tasks, type Task } from "./tasks.ts";

const args = process.argv.slice(2);
const trace = args.includes("--trace");
const [count, word = ""] = args.filter((arg) => arg !== "--trace");
const runs = Number(count ?? 3);
const client = new Anthropic();
const home = process.cwd();

async function runTask(task: Task) {
  const dir = await mkdtemp(join(tmpdir(), "agent-eval-"));
  for (const [path, content] of Object.entries(task.files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }

  const reads: string[] = [];
  let calls = 0;
  let declined = 0;
  let tokens = 0;
  let answer = "";
  const approve = autoApprove(task, dir);
  process.chdir(dir);
  try {
    answer = await runTurn(client, [], task.prompt, {
      contextBudget: task.contextBudget,
      onCleared: (n) => trace && console.log(`    (cleared ${n})`),
      onContext: (size) => (tokens += size),
      onToolCall: (name, input) => {
        calls++;
        if (trace) console.log(`    ${summarizeCall(name, input).slice(0, 90)}`);
        if (name === "read_file") reads.push(resolve(String((input as { path?: unknown }).path)));
      },
      approve: async (name, input) => {
        const yes = await approve(name, input);
        if (!yes) declined++;
        return yes;
      },
    });
    const passed = task.passed(dir, answer);
    if (!passed) console.log(`  failed, answer was: ${JSON.stringify(answer.slice(0, 200))}`);
    return { passed, calls, repeated: reads.length - new Set(reads).size, declined, tokens };
  } catch (error) {
    // A sign-in or billing problem would fail every run the same way, so stop.
    if (error instanceof Anthropic.APIError) throw error;
    console.log(`  failed: ${error instanceof Error ? error.message : error}`);
    return { passed: false, calls, repeated: reads.length - new Set(reads).size, declined, tokens };
  } finally {
    process.chdir(home);
    await rm(dir, { recursive: true, force: true });
  }
}

const table = [];
for (const task of tasks.filter((t) => t.name.includes(word))) {
  const results: Awaited<ReturnType<typeof runTask>>[] = [];
  for (let run = 1; run <= runs; run++) {
    console.log(`${task.name}: run ${run} of ${runs}`);
    results.push(await runTask(task));
  }
  const average = (key: "calls" | "repeated" | "declined" | "tokens") =>
    Math.round((results.reduce((sum, r) => sum + r[key], 0) / runs) * 10) / 10;
  table.push({
    task: task.name,
    passed: `${results.filter((r) => r.passed).length}/${runs}`,
    "tool calls": average("calls"),
    "repeated reads": average("repeated"),
    declined: average("declined"),
    tokens: Math.round(average("tokens")),
  });
}
console.table(table);
