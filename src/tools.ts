// Tool definitions and execution.
import { readFile } from "node:fs/promises";
import type Anthropic from "@anthropic-ai/sdk";

export type ToolResult = { content: string; isError?: boolean };

/** The menu: all the model knows about each tool. */
export const tools: Anthropic.Tool[] = [
  {
    name: "read_file",
    description: "Read a text file and return its contents. Relative paths start from the current directory.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string", description: "Path of the file to read" } },
      required: ["path"],
    },
  },
];

/**
 * Run one tool call. `input` comes from the model, so check it before use.
 * Never throw: report failures with isError so Claude can react to them.
 */
export async function executeTool(name: string, input: unknown): Promise<ToolResult> {
  if (name !== "read_file") return fail(`Unknown tool: ${name}`);

  const path = (input as { path?: unknown } | null)?.path;
  if (typeof path !== "string") return fail("read_file needs a string `path`");

  try {
    return { content: await readFile(path, "utf8") };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

const fail = (content: string): ToolResult => ({ content, isError: true });
