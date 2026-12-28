// Terminal plumbing only: read a line, hand it to the agent, print the reply.
import { createInterface } from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { runTurn } from "./agent.ts";

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [];
const rl = createInterface({ input: process.stdin, output: process.stdout });

rl.on("close", () => process.exit(0));
console.log("coding-agent. Ctrl+D to quit.");

while (true) {
  const line = (await rl.question("\n> ")).trim();
  if (!line) continue;
  try {
    console.log(await runTurn(client, messages, line));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
  }
}
