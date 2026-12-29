// Keeping the conversation small enough.
import type Anthropic from "@anthropic-ai/sdk";

/** Our own limit, not the model's: Haiku's window is 1M, but its price goes up past 100K. */
export const CONTEXT_BUDGET = Number(process.env.CONTEXT_BUDGET) || 100_000;
export const CLEAR_AT = 0.8;
export const KEEP_RESULTS = 3;

const CLEARED = "[cleared to save space. You already saw this: rely on your notes, do not run it again to check them]";
const SMALL = 200;

/** Identifies "the same request again". */
export const callKey = (name: string, input: unknown) => JSON.stringify([name, input]);

/**
 * Replace old tool results with a note, and return the calls whose results went.
 * The newest long ones stay, and so does everything in the last message: the model hasn't seen it yet.
 */
export function clearOldToolResults(messages: Anthropic.MessageParam[]): string[] {
  const calls = new Map<string, string>();
  const results: { block: Anthropic.ToolResultBlockParam; index: number }[] = [];
  messages.forEach((message, index) => {
    if (!Array.isArray(message.content)) return;
    for (const block of message.content) {
      if (block.type === "tool_use") calls.set(block.id, callKey(block.name, block.input));
      // Short results (notes, "Wrote x", earlier placeholders) are not worth clearing.
      if (block.type === "tool_result" && typeof block.content === "string" && block.content.length > SMALL) {
        results.push({ block, index });
      }
    }
  });

  const cleared: string[] = [];
  for (const { block, index } of results.slice(0, -KEEP_RESULTS)) {
    if (index === messages.length - 1) continue;
    block.content = CLEARED;
    cleared.push(calls.get(block.tool_use_id) ?? block.tool_use_id);
  }

  if (cleared.length > 0) dropThinking(messages);
  return cleared;
}

// The API ties each thinking block to the exact history before it. After an edit, sending
// one back can fail the request, so they all go.
function dropThinking(messages: Anthropic.MessageParam[]) {
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.content)) continue;
    const kept = message.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking");
    message.content = kept.length > 0 ? kept : [{ type: "text", text: "(reasoning removed)" }];
  }
}
