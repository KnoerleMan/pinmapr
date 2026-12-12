# 0012 – VS Code extension structure

## Context

Phase 2 adds a VS Code extension on top of the phase 1 core (M9: language features and commands).

## Decision

- **Package name** `pinmapr-vscode` (publisher `pinmapr`, id `pinmapr.pinmapr-vscode`): VS Code needs an
  unscoped name. Engine `^1.100.0`; `@types/vscode` is pinned to the same minimum.
- **Bundle**: esbuild → `dist/extension.cjs` (CommonJS, `vscode` external). The board JSON Schema is
  copied to `dist/schemas/` and registered through `yamlValidation`, so the Red Hat YAML extension (if
  installed) adds schema completion on top of ours.
- **No language server** (as planned): providers are registered directly. All logic lives in pure
  modules under `src/language/` (locate the cursor in the YAML AST, completion, hover, quick fixes) and is
  unit-tested with Vitest; the `vscode` adapters are thin.
- **One validation per document version**, cached; on open immediately, on change debounced (250 ms).
  The project root, vendored device and `pinmapr.config.yaml` are found exactly like the CLI does.
  A file watcher on `.pinmapr/devices/*.json` and `pinmapr.config.yaml` re-checks open boards.
- **Shared code instead of duplicates**: pack lookup (`core/pack.ts`, zip via `fflate`) and the
  generator orchestration (`codegen/generate.ts`, I/O injected through `GenerateHost`) moved out of
  the CLI, so CLI and extension behave identically.
- **Completion** lists all GPIO pins with their status (`free`, `used by …`, `reserved: …`); pins that
  offer the signal's function and are free sort first. Functions are limited to the current pin.
- **Quick fixes**: move to a free pin offering the function (up to five, first is preferred) for
  pin-related rules; add `init: low|high`; add `ignore: { <rule>: "TODO: explain why this is intended" }`
  for rules that can be ignored. The placeholder reason is deliberately visible in review.
- **Workspace trust**: external generator commands (`command:`) run only in trusted workspaces;
  everything else works in restricted mode.
- **New Board** (M9 version): devices from `pinmapr.dataPath` (folder or zip) and already vendored
  ones; writes a valid skeleton (`core.newBoardText`). M12 adds the remote sources.
- **Integration tests**: `@vscode/test-electron` with VS Code 1.100.0 (the engine minimum), mocha 11
  (CommonJS; mocha 12 is ESM-only and cannot be loaded by the test host), test files bundled with
  esbuild, workspace = temporary copy of the example, run under `xvfb-run` when there is no display.
  `pnpm test:integration`; runs in GitHub Actions and Azure Pipelines.

## Consequences

The extension downloads nothing at runtime for local work. Moving to a language server later would
reuse `src/language/` unchanged.
