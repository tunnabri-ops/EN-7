---
name: en7
description: Validate .env files against .env.example, diff env files with masked values, generate a safe .env.example, and check .gitignore coverage. Use before deploys, in CI, or when a new teammate sets up a project.
---

# EN-7

Run `node bin/en7.js check [env] [example]` to validate; exit code 1 means
errors. `diff`, `example`, `format` and `doctor` cover comparison, safe
template generation, sorting and `.gitignore` checks. Secret values are
masked in every output — never paste a real `.env` into a chat or issue;
run EN-7 locally and share the report instead. For agents, `node bin/en7.js
mcp` serves the same operations over MCP stdio.
