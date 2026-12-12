# 0011 – Standalone executables and release assets

## Context

Users have no Node.js. M8 asks for Bun-compiled executables, CI tests against them on Windows and
Linux (GitHub and Azure), release assets and a quick start.

## Decision

- **Compile** `dist/pinmapr.cjs` (the esbuild bundle, so both artifacts run exactly the same code)
  with `bun build --compile --minify`, cross-compiled from Linux for `bun-windows-x64`,
  `bun-linux-x64` and `bun-linux-arm64` (`pnpm compile`). Bun is a pinned devDependency (1.4.5).
  `.env` and `bunfig.toml` autoloading is disabled: the binary runs inside users' repositories.
  Executables are ~105–116 MB, almost all of it the Bun runtime.
- **CI**: the Linux job compiles all three and runs the CLI test suite against `pinmapr-linux-x64`
  and `pinmapr.cjs` (`PINMAPR_BIN`); dependent jobs run it against the Windows executable on
  `windows-latest` and the arm64 executable on `ubuntu-24.04-arm`, plus a smoke test without Node on
  `PATH`. Azure Pipelines mirrors this (Linux + Windows; Azure has no hosted arm64 Linux pool).
- **Data packs** ship as zip files (`pinmapr-data-<pack>-<version>.zip`, one top-level folder per pack,
  deterministic: sorted entries, fixed timestamps). `pack add/verify --from` accepts a pack folder,
  a zip, or a folder containing either, so a downloaded asset needs no unpacking. Zips are read with
  `fflate` (pure JS).
- **Integrity** hashes device files with LF line endings, so a CRLF checkout (Windows `autocrlf`)
  does not cause false `pack-integrity` errors. Hashes of existing files are unchanged (they are LF).
- **Release**: `pnpm release:assets` collects executables, `pinmapr.cjs`, pack zips, the VSIX (once
  phase 2 builds one) and `SHA256SUMS` in `dist/release/`. The GitHub workflow runs on `v*` tags and
  attaches the assets to a **draft** release; Azure keeps them as a pipeline artifact. Publishing stays
  a manual step of the owner (CLAUDE.md).
- No code signing yet: Windows SmartScreen may warn on first run. Signing needs a certificate from
  the owner.

## Consequences

Release size is dominated by three ~110 MB executables. If that becomes a problem, `--bytecode` or a
smaller runtime can be evaluated without changing the CLI code.
