// Terminal plumbing: read a line, hand it to the agent, show what it does.
import { createInterface } from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { runTurn, type Hooks } from "./agent.ts";
import { describeCall, describeContext, summarizeCall } from "./display.ts";
import { RULES_FILE, savedRules } from "./permissions.ts";

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [];
const rl = createInterface({ input: process.stdin, output: process.stdout });

rl.on("close", () => process.exit(0));
console.log("coding-agent. Ctrl+D to quit.");

const rules = savedRules(process.cwd());
let contextTokens = 0;
const hooks: Hooks = {
  onContext: (tokens) => (contextTokens = tokens),
  onCleared: (count) => console.log(`(cleared ${count} old tool result(s) to save space)`),
  onToolCall: (name, input) => console.log(summarizeCall(name, input)),
  approve: async (name, input) => {
    if (rules.has(name, input)) return true;
    console.log(describeCall(name, input));
    const answer = (await rl.question("Allow? [y]es / [a]lways / [N]o ")).trim().toLowerCase();
    if (answer === "a") {
      rules.add(name, input);
      console.log(`Saved to ${RULES_FILE}`);
    }
    return answer === "y" || answer === "a";
  },
};

while (true) {
  const line = (await rl.question("\n> ")).trim();
  if (!line) continue;
  try {
    console.log(await runTurn(client, messages, line, hooks));
    console.log(describeContext(contextTokens));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
  }
}
