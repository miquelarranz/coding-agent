// The agent loop.
import type Anthropic from "@anthropic-ai/sdk";
import { executeTool, tools } from "./tools.ts";

export const MODEL = "claude-haiku-5-5";

/** Stop after this many rounds in a row where every tool call failed. */
export const MAX_FAILED_ROUNDS = 3;
/** Backstop for a model that keeps calling tools successfully and never finishes. */
export const MAX_ROUNDS = 25;

/** Every other tool waits for the user's OK. */
const SAFE_TOOLS = new Set(["read_file"]);

export type Hooks = {
  /** Called before each tool call, to show it. */
  onToolCall?: (name: string, input: unknown) => void;
  /** Ask the user. Without this, anything that needs an OK is declined. */
  approve?: (name: string, input: unknown) => Promise<boolean>;
};

/**
 * Handle one thing the user typed, and return the text to show them.
 * `messages` is the whole conversation: the API keeps no state.
 */
export async function runTurn(
  client: Anthropic,
  messages: Anthropic.MessageParam[],
  userText: string,
  { onToolCall, approve }: Hooks = {},
): Promise<string> {
  messages.push({ role: "user", content: userText });
  let failedRounds = 0;

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const response = await client.messages.create({ model: MODEL, max_tokens: 16000, tools, messages });
    const { stop_reason, content } = response;

    // Anything else (max_tokens, refusal) may hold a half-written tool call: run nothing, keep nothing.
    if (stop_reason !== "end_turn" && stop_reason !== "tool_use") {
      throw new Error(`The model stopped early (${stop_reason}).`);
    }
    messages.push({ role: "assistant", content });

    if (stop_reason === "end_turn") {
      return content.map((block) => (block.type === "text" ? block.text : "")).join("");
    }

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of content) {
      if (block.type !== "tool_use") continue;
      onToolCall?.(block.name, block.input);
      const allowed = SAFE_TOOLS.has(block.name) || (await approve?.(block.name, block.input)) === true;
      const result = allowed
        ? await executeTool(block.name, block.input)
        : { content: "The user declined this call.", isError: true };
      results.push({ type: "tool_result", tool_use_id: block.id, content: result.content, is_error: result.isError });
    }
    messages.push({ role: "user", content: results });

    failedRounds = results.every((result) => result.is_error) ? failedRounds + 1 : 0;
    if (failedRounds === MAX_FAILED_ROUNDS) {
      return `Stopped: the tools failed ${MAX_FAILED_ROUNDS} times in a row. What should I try instead?`;
    }
  }

  return `Stopped after ${MAX_ROUNDS} rounds of tool calls. Should I keep going?`;
}
