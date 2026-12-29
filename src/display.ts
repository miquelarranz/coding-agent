// How things look in the terminal.
import { CONTEXT_BUDGET } from "./context.ts";

// The model writes these strings. Show control characters instead of letting the
// terminal obey them, or a call could be disguised on the approval screen.
const visible = (text: string) =>
  text.replace(
    /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

const fields = (input: unknown) => Object.entries((input ?? {}) as Record<string, unknown>);

export function describeContext(tokens: number): string {
  const percent = Math.round((tokens / CONTEXT_BUDGET) * 100);
  return `context: ${percent}% (${tokens.toLocaleString("en-US")} tokens)`;
}

/** One line per call. */
export function summarizeCall(name: string, input: unknown): string {
  const args = Object.fromEntries(fields(input));
  const main = String(args.command ?? args.path ?? args.text ?? "");
  return `→ ${visible(name)} ${visible(main).replaceAll("\n", "\\n")}`;
}

/** Everything the call would do, so it can be judged before saying yes. */
export function describeCall(name: string, input: unknown): string {
  const lines = fields(input).map(
    ([key, value]) => `  ${visible(key)}: ${visible(String(value)).replaceAll("\n", "\n    ")}`,
  );
  return [visible(name), ...lines].join("\n");
}
