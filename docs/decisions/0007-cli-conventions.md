# 0007 – CLI conventions

## Context

M4 introduces the `pinmapr` CLI. It must run unchanged on Node.js (bundle) and as a Bun-compiled
executable.

## Decision

- **Framework:** `commander` (pure JS, no dependencies). The CLI core is `run(argv, io)`, which never
  calls `process.exit`; `bin.ts` is a thin wrapper. Tests run in-process or, with `PINMAPR_BIN`, against
  `pinmapr.cjs` or a compiled executable — the same test file.
- **Exit codes:** 0 success, 1 validation/check failure, 2 usage error (unknown option, missing file),
  3 internal error.
- **Project root:** the nearest directory (from the board file) containing `.pinmapr/`,
  `pinmapr.config.yaml` or `.git`; `--root` overrides. The device file is `<root>/.pinmapr/devices/<part>.json`.
- **Pack location** for `pack add`/`pack verify --from`: `--from <dir>` (a pack folder or a folder of
  packs, e.g. the repository's `data/`), else `$PINMAPR_DATA`. Zip packs and release downloads follow
  in M8/M12.
- **`pack add --board`** updates `device.pack` and `device.integrity` with targeted edits.
- **`pack verify`** checks every board below the root (or `--board`) against its vendored file and,
  with `--from`, each vendored file against the pack's sha256.
- **Paths in output** are relative to the working directory with forward slashes, so CI logs and SARIF
  are identical on Windows and Linux.
- **`schema`** writes a device-specific JSON Schema (pin/function enums plus `if/then` rules for
  valid pins per function and functions per pin) for the Red Hat YAML extension.
- **`export`** refuses boards with errors, like `generate`.

## Consequences

CI pipelines only need the executable and the committed `.pinmapr/` folder; no network access.
