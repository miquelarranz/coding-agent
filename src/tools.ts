// Tool definitions and execution.
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";

export type ToolResult = { content: string; isError?: boolean };

export const COMMAND_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 20_000;

const define = (name: string, description: string, fields: Record<string, string>): Anthropic.Tool => ({
  name,
  description,
  input_schema: {
    type: "object",
    properties: Object.fromEntries(
      Object.entries(fields).map(([field, about]) => [field, { type: "string", description: about }]),
    ),
    required: Object.keys(fields),
  },
});

const PATH = "File path. Relative paths start from the current directory.";

/** The menu: all the model knows about each tool. */
export const tools: Anthropic.Tool[] = [
  define("read_file", "Read a text file and return its contents.", { path: PATH }),
  define("write_file", "Create a file, or replace all of its contents. The user may be asked first.", {
    path: PATH,
    content: "The whole new contents",
  }),
  define("edit_file", "Replace one exact piece of text in a file. The user may be asked first.", {
    path: PATH,
    old_text: "Text to replace. It must appear exactly once in the file.",
    new_text: "Text to put in its place",
  }),
  define("take_note", "Save something you will need later. Old tool results get cleared, notes never do.", {
    text: "The facts to remember",
  }),
  define("run_command", "Run a shell command in the current directory and return its output. The user may be asked first.", {
    command: "The command to run. It gets no input and is stopped after 60 seconds.",
  }),
];

/**
 * Run one tool call. `input` comes from the model, so check it before use.
 * Never throw: report failures with isError so Claude can react to them.
 */
export async function executeTool(
  name: string,
  input: unknown,
  timeoutMs = COMMAND_TIMEOUT_MS,
): Promise<ToolResult> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return fail(`Unknown tool: ${name}`);

  const args = (input ?? {}) as Record<string, string>;
  for (const field of tool.input_schema.required ?? []) {
    if (typeof args[field] !== "string") return fail(`${name} needs a string \`${field}\``);
  }

  // The same resolving as the permission check, so what was checked is what gets opened.
  const path = typeof args.path === "string" ? resolve(args.path) : "";

  try {
    switch (name) {
      case "take_note":
        // The note already sits in the history, as the input of this call.
        return { content: "Noted." };
      case "read_file":
        return { content: await readFile(path, "utf8") };
      case "write_file":
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, args.content);
        return { content: `Wrote ${args.path}` };
      case "edit_file": {
        const parts = (await readFile(path, "utf8")).split(args.old_text);
        if (!args.old_text || parts.length !== 2) {
          return fail(`old_text must appear exactly once in ${args.path}`);
        }
        await writeFile(path, parts.join(args.new_text));
        return { content: `Edited ${args.path}` };
      }
      case "run_command":
        return await runCommand(args.command, timeoutMs);
      default:
        return fail(`No implementation for ${name}`);
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

function runCommand(command: string, timeoutMs: number): Promise<ToolResult> {
  return new Promise((resolve) => {
    // Its own process group, so stopping it also stops whatever it started.
    const child = spawn(command, { shell: true, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const stop = () => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // already gone
      }
    };
    let output = "";
    let timedOut = false;
    const collect = (chunk: string) => {
      if (output.length <= MAX_OUTPUT_CHARS) output += chunk;
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);

    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    process.once("exit", stop);

    const done = (result: ToolResult) => {
      clearTimeout(timer);
      process.off("exit", stop);
      resolve(result);
    };
    child.on("error", (error) => done(fail(error.message)));
    child.on("close", (code) => {
      let content = output.length > MAX_OUTPUT_CHARS ? `${output.slice(0, MAX_OUTPUT_CHARS)}\n[output cut]` : output;
      if (timedOut) content += `\n[stopped after ${timeoutMs / 1000}s]`;
      else if (code !== 0) content += `\n[exit code ${code}]`;
      done({ content: content.trim() || "(no output)", isError: timedOut || code !== 0 });
    });
  });
}

const fail = (content: string): ToolResult => ({ content, isError: true });
