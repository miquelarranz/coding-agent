// Terminal plumbing: read a line, hand it to the agent, show what it does.
import { createInterface } from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { runTurn, type Hooks } from "./agent.ts";
import { describeCall, summarizeCall } from "./display.ts";

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [];
const rl = createInterface({ input: process.stdin, output: process.stdout });

rl.on("close", () => process.exit(0));
console.log("coding-agent. Ctrl+D to quit.");

const hooks: Hooks = {
  onToolCall: (name, input) => console.log(summarizeCall(name, input)),
  approve: async (name, input) => {
    console.log(describeCall(name, input));
    return (await rl.question("Allow? [y/N] ")).trim().toLowerCase() === "y";
  },
};

while (true) {
  const line = (await rl.question("\n> ")).trim();
  if (!line) continue;
  try {
    console.log(await runTurn(client, messages, line, hooks));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
  }
}
