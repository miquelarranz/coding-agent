// The agent loop.
import type Anthropic from "@anthropic-ai/sdk";
import { CLEAR_AT, CONTEXT_BUDGET, callKey, clearOldToolResults } from "./context.ts";
import { needsApproval } from "./permissions.ts";
import { executeTool, tools } from "./tools.ts";

export const MODEL = "claude-haiku-5-5";

/** Stop after this many rounds in a row where every tool call failed. */
export const MAX_FAILED_ROUNDS = 3;
/** Backstop for a model that keeps calling tools successfully and never finishes. */
export const MAX_ROUNDS = 25;

/** Stop when the model wants something again that has already been cleared this many times. */
const MAX_TIMES_CLEARED = 2;

// Must stay the same all session: the API checks that the history before its reasoning is unchanged.
const SYSTEM =
  "Old tool results are cleared from this conversation to save space. " +
  "Before reading the next file, save what you need from the last one with take_note.";

export type Hooks = {
  /** Size the conversation is kept under. The evals shrink it to force clearing. */
  contextBudget?: number;
  /** Called after each reply with the size of the conversation in tokens. */
  onContext?: (tokens: number) => void;
  /** Called when old tool results were cleared to save space. */
  onCleared?: (count: number) => void;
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
  { contextBudget = CONTEXT_BUDGET, onContext, onCleared, onToolCall, approve }: Hooks = {},
): Promise<string> {
  messages.push({ role: "user", content: userText });
  let failedRounds = 0;
  const timesCleared = new Map<string, number>();

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const response = await client.messages.create({ model: MODEL, max_tokens: 16000, system: SYSTEM, tools, messages });
    const { stop_reason, content, usage } = response;
    // Cached tokens are counted apart, but take up room all the same. The reply joins the history too.
    const contextTokens =
      usage.input_tokens +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0) +
        usage.output_tokens;
    onContext?.(contextTokens);
    const trim = () => {
      if (contextTokens < contextBudget * CLEAR_AT) return;
      const cleared = clearOldToolResults(messages);
      for (const key of cleared) timesCleared.set(key, (timesCleared.get(key) ?? 0) + 1);
      if (cleared.length > 0) onCleared?.(cleared.length);
    };

    // Anything else (max_tokens, refusal) may hold a half-written tool call: run nothing, keep nothing.
    if (stop_reason !== "end_turn" && stop_reason !== "tool_use") {
      throw new Error(`The model stopped early (${stop_reason}).`);
    }
    messages.push({ role: "assistant", content });

    if (stop_reason === "end_turn") {
      trim();
      return content.map((block) => (block.type === "text" ? block.text : "")).join("");
    }

    const results: Anthropic.ToolResultBlockParam[] = [];
    let goingInCircles = false;
    for (const block of content) {
      if (block.type !== "tool_use") continue;
      onToolCall?.(block.name, block.input);
      if ((timesCleared.get(callKey(block.name, block.input)) ?? 0) >= MAX_TIMES_CLEARED) {
        goingInCircles = true;
        const content = "Not run: this was already cleared twice.";
        results.push({ type: "tool_result", tool_use_id: block.id, content, is_error: true });
        continue;
      }
      const allowed = !needsApproval(block.name, block.input, process.cwd()) || (await approve?.(block.name, block.input)) === true;
      const result = allowed
        ? await executeTool(block.name, block.input)
        : { content: "The user declined this call.", isError: true };
      results.push({ type: "tool_result", tool_use_id: block.id, content: result.content, is_error: result.isError });
      // A changed file is worth reading again.
      if (!result.isError && (block.name === "write_file" || block.name === "edit_file")) timesCleared.clear();
    }
    messages.push({ role: "user", content: results });
    trim();
    if (goingInCircles) {
      return "Stopped: I keep needing something that was cleared, so this doesn't fit in the context budget. Try a smaller task or a bigger budget.";
    }

    failedRounds = results.every((result) => result.is_error) ? failedRounds + 1 : 0;
    if (failedRounds === MAX_FAILED_ROUNDS) {
      return `Stopped: the tools failed ${MAX_FAILED_ROUNDS} times in a row. What should I try instead?`;
    }
  }

  return `Stopped after ${MAX_ROUNDS} rounds of tool calls. Should I keep going?`;
}
