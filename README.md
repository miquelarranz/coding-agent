# coding-agent

A minimal coding agent, built to learn how the real ones work.

    npm test            # offline, uses a fake client
    npm run typecheck
    npm start           # real API calls, billed to your Console organization

Sign in with Anthropic's CLI (`ant auth login`) or set `ANTHROPIC_API_KEY`.
CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

## Steps

1. Chat loop with one tool, `read_file`  <- current
2. Edit files and run commands
3. Ask permission before anything risky
4. Trim context in long sessions
5. A few test tasks, to measure whether a change helps

Until step 3, `read_file` can read any file you can, and what it reads is sent to the API.
