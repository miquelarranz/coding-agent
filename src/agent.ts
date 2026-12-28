// YOURS: the agent loop.
import type Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-haiku-5-5";

/**
 * Handle one thing the user typed, and return Claude's final text.
 * `messages` is the whole conversation: append to it, the API keeps no state.
 *
 * 1. Append the user's text.
 * 2. Call client.messages.create with MODEL, max_tokens, tools and messages.
 * 3. Look at response.stop_reason:
 *    - "tool_use": append the assistant turn, run every tool_use block,
 *      append the tool_result blocks, go to 2.
 *    - "end_turn": append the assistant turn, return its text.
 *    - anything else: throw an Error that names the stop_reason. Run no tools,
 *      and don't append the assistant turn.
 */
export async function runTurn(
  client: Anthropic,
  messages: Anthropic.MessageParam[],
  userText: string,
): Promise<string> {
  throw new Error("TODO: runTurn");
}
