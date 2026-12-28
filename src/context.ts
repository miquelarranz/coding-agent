// Keeping the conversation small enough.
import type Anthropic from "@anthropic-ai/sdk";

/** Our own limit, not the model's: Haiku's window is 1M, but its price goes up past 100K. */
export const CONTEXT_BUDGET = Number(process.env.CONTEXT_BUDGET) || 100_000;
export const CLEAR_AT = 0.8;
export const KEEP_RESULTS = 3;

const CLEARED = "[cleared to save space. Run the tool again if you need it]";
const SMALL = 200;

/**
 * Replace old tool results with a note, and return how many were replaced.
 * The newest ones stay, and so does everything in the last message: the model hasn't seen it yet.
 */
export function clearOldToolResults(messages: Anthropic.MessageParam[]): number {
  const results = messages.flatMap((message, index) =>
    Array.isArray(message.content)
      ? message.content.flatMap((block) => (block.type === "tool_result" ? [{ block, index }] : []))
      : [],
  );

  let cleared = 0;
  for (const { block, index } of results.slice(0, -KEEP_RESULTS)) {
    const unseen = index === messages.length - 1;
    if (unseen || typeof block.content !== "string" || block.content.length <= SMALL) continue;
    block.content = CLEARED;
    cleared++;
  }

  if (cleared > 0) dropThinking(messages);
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
