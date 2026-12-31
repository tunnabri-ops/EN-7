# EN-7

Validate `.env` files against `.env.example` before your build breaks.

A missing key, an empty secret, a port typed as a word, a placeholder that
shipped to production — EN-7 catches all of it in one command, with secret
values masked in every report. Zero dependencies, Node.js 18+.

Inspired by [kelterkum/env-kestrel](https://github.com/kelterkum/env-kestrel).

## Quick start

```bash
git clone https://github.com/tunnabri-ops/EN-7.git
cd EN-7
node bin/en7.js check /path/to/your/.env /path/to/your/.env.example
```

Or run it inside your own project, where it defaults to `.env` and
`.env.example` in the current directory:

```bash
node /path/to/EN-7/bin/en7.js check
```

Exit code is `1` when validation finds errors, so it works as a CI gate:

```yaml
- run: node EN-7/bin/en7.js check .env .env.example
```

## What it checks

- **Missing / empty keys** — everything in `.env.example` must exist and be set.
- **Types** — `port`, `boolean`, `integer`, `number`, `url`, `email`, `json`,
  `enum(...)`, `path`. Types are inferred from the example value, or declared
  in a comment above the key:

  ```ini
  # type: port, required
  PORT=3000
  # type: enum(dev,staging,prod), optional
  MODE=dev
  # type: integer, min: 1, max: 8
  WORKERS=2
  ```

- **Placeholder secrets** — `changeme`, `your-key-here`, `xxx` and friends are
  errors; short or predictable secrets warn.
- **Extra keys** — present in `.env` but not documented in the example
  (often a typo).
- **Duplicates, bad lines, lowercase names**, and `${VAR}` references to
  variables that are not defined.
- **`.gitignore` coverage** — `doctor` verifies `.env` is actually ignored.

A JSON schema can extend or override the example. Put `env.schema.json`
next to your env file:

```json
{ "WORKERS": { "type": "integer", "min": 1, "max": 8, "required": false } }
```

## Commands

| Command | What it does |
|---|---|
| `en7 check [env] [example] [--json]` | Validate; exit 1 on errors |
| `en7 diff <a> <b> [--json]` | Added/removed/changed keys, values masked |
| `en7 example [env]` | Print a shareable `.env.example` with safe sample values |
| `en7 format [env]` | Print sorted, comments kept with their keys |
| `en7 doctor [dir]` | `.gitignore` check, then validate |
| `en7 studio [port]` | Local web studio on `127.0.0.1` (default 4177) |
| `en7 mcp` | MCP stdio server with 5 tools |

## Studio and MCP

`en7 studio` serves a paste-and-validate page locally; nothing leaves the
machine. `en7 mcp` exposes `validate_env`, `diff_env`, `make_example`,
`format_env` and `check_gitignore` to AI agents over stdio — results are
masked, so an agent never sees your real secret values.

## Honest limits

- EN-7 validates shape, not truth: a well-formed but wrong database URL passes.
- Type inference from example values is a heuristic; declare `type:` comments
  or a schema when it matters.
- It reads files you point it at. It does not load variables into your shell
  or your app, and it never sends anything over the network.
- Secret-strength checks are simple length/predictability heuristics, not an
  entropy audit.

## Tests

```bash
npm test   # 20 tests, node:test, no dependencies
```

## License

MIT — see [LICENSE](LICENSE).
