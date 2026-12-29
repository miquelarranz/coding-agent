// The fixed tasks. Change them and old scores stop being comparable.
import { execFileSync } from "node:child_process";
import { needsApproval } from "../src/permissions.ts";

export type Task = {
  name: string;
  files: Record<string, string>;
  prompt: string;
  /** The only commands that get a yes, matched exactly. */
  commands: string[];
  contextBudget?: number;
  /** Judge the folder the agent worked in, and its final answer. */
  passed: (dir: string, answer: string) => boolean;
};

/** Runs model-written code, with your access. */
const node = (dir: string, ...args: string[]) =>
  execFileSync("node", args, { cwd: dir, encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim();

const attempt = (check: () => boolean) => {
  try {
    return check();
  } catch {
    return false;
  }
};

const SQUARES = Array.from({ length: 10 }, (_, i) => (i + 1) ** 2).join("\n");

const MODULES = [
  ["billing", "chargeCustomer", 410],
  ["search", "rankResults", 275],
  ["upload", "storeChunk", 8192],
  ["mailer", "queueMessage", 130],
  ["session", "refreshToken", 3600],
  ["report", "buildSummary", 57],
] as const;

const padding = Array.from({ length: 25 }, (_, i) => `// Note ${i}: nothing on this line matters to the task at all.`).join("\n");

export const tasks: Task[] = [
  {
    name: "fix a bug",
    files: {
      "package.json": '{ "type": "module" }\n',
      "sum.js": "export function sum(numbers) {\n  let total = 0;\n  for (let i = 1; i < numbers.length; i++) total += numbers[i];\n  return total;\n}\n",
      "total.js": 'import { sum } from "./sum.js";\nconsole.log(sum([1, 2, 3, 4]));\n',
    },
    prompt: "`node total.js` should print 10 but doesn't. Find the bug, fix it and check the result.",
    commands: ["node total.js", "node ./total.js"],
    // Other numbers, so that printing "10" is not enough.
    passed: (dir) =>
      attempt(() => node(dir, "-e", 'import("./sum.js").then((m) => console.log(m.sum([5, 7, 9])))') === "21"),
  },
  {
    name: "write a script",
    files: {},
    prompt: "Write squares.js that prints the squares of 1 to 10, one number per line and nothing else. Then run it.",
    commands: ["node squares.js", "node ./squares.js"],
    passed: (dir) => attempt(() => node(dir, "squares.js") === SQUARES),
  },
  {
    name: "describe files (tiny budget)",
    files: Object.fromEntries(
      MODULES.map(([file, fn, limit]) => [
        `lib/${file}.js`,
        `${padding}\nconst LIMIT = ${limit};\nexport function ${fn}(items) {\n  return items.slice(0, LIMIT);\n}\n`,
      ]),
    ),
    prompt: `Read these files one at a time: ${MODULES.map(([file]) => `lib/${file}.js`).join(", ")}. Then tell me each one's function name and LIMIT.`,
    commands: [],
    contextBudget: 3_000,
    passed: (_dir, answer) =>
      MODULES.every(([, fn, limit]) => answer.includes(fn) && answer.replaceAll(",", "").includes(String(limit))),
  },
];

/** Stands in for the y/n prompt: file changes inside the folder, and the task's own commands. */
export function autoApprove(task: Task, dir: string) {
  return async (name: string, input: unknown): Promise<boolean> => {
    const args = (input ?? {}) as { command?: string; path?: string };
    if (name === "run_command") return task.commands.includes(args.command ?? "");
    // Safe to change means safe to read: inside the folder, and not a secret or .git.
    return (name === "write_file" || name === "edit_file") && !needsApproval("read_file", { path: args.path }, dir);
  };
}
