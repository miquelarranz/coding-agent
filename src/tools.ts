// YOURS: tool definitions and execution.
import type Anthropic from "@anthropic-ai/sdk";

export type ToolResult = { content: string; isError?: boolean };

/** What Claude is told it can call. Step 1: read_file, with a string `path`. */
export const tools: Anthropic.Tool[] = [];

/**
 * Run one tool call. `input` comes from the model, so check it before use.
 * Never throw: report failures with isError so Claude can react to them.
 */
export async function executeTool(name: string, input: unknown): Promise<ToolResult> {
  throw new Error("TODO: executeTool");
}
