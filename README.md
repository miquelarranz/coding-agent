# coding-agent

A minimal coding agent, built to learn how the real ones work.

    npm test            # offline, uses a fake client
    npm run typecheck
    npm run eval        # real model, 3 fixed tasks, 3 runs each (`-- 1` for one run, `--trace` to see each call)
    npm start           # real API calls, billed to your Console organization

Sign in with Anthropic's CLI (`ant auth login`) or set `ANTHROPIC_API_KEY`.
CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

## Steps

1. Chat loop with one tool, `read_file`
2. Edit files and run commands
3. Ask permission before anything risky
4. Trim context in long sessions
5. A few test tasks, to measure whether a change helps  <- current

## Permissions

Without asking: reading files in the folder you started from, and creating new ones there.
Asks first: changing a file, running a command, `.env`-style and key files, `.git`,
and anything outside the folder. Answer `y` (once), `a` (always, exact match) or `n`.
"Always" answers are saved in `~/.coding-agent/permissions.json`, per folder.

This is not a sandbox: an allowed command has the same access you do. A saved `npm test`
runs whatever the tests contain, including a new test file the agent created without asking.

## Context

A meter shows the size of the conversation against a budget of 100,000 tokens. Past 80%,
old tool results are replaced with a note (the newest three stay). This is clearing, not
compaction: nothing is summarized. The model can
save facts with `take_note`, and the agent stops if the model keeps asking for what was cleared. Set `CONTEXT_BUDGET` to a small number to watch it work.

## Evals

`npm run eval` runs the tasks in `eval/tasks.ts` in temporary folders and prints pass rate, tool
calls, repeated reads, declined calls and tokens. Nobody is there to answer y/n, so file changes
inside the folder and each task's listed commands are approved. Those commands run code the model
wrote, with your access: a temporary folder is not a sandbox.
