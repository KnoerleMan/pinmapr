# Progress

Status of the milestones in `docs/phase-1-backlog.md` and `docs/phase-2-backlog.md`.

| Milestone | Status |
| --- | --- |
| M0 – Repository bootstrap | done |
| M1 – Model and contracts | done |
| M2 – STM32 importer | done |
| M3 – Core | done |
| M4 – CLI basics | done |
| M5 – Code generation | done |
| M6 – Migration | done |
| M7 – Reports | done |
| M8 – Standalone executables and release | done |
| M9 – Extension skeleton and text editor support | done |
| M10 – Visual editor | done |
| M11 – Code preview | done |
| M12 – Data packs from the extension | done |
| M13 – Package view | done |
| M14 – Packaging and review | done |

## What works

- M0: pnpm workspace with ten packages, strict TypeScript, ESLint + Prettier, Vitest, esbuild,
  CI for GitHub Actions and Azure Pipelines.

- M1: TypeBox schemas `board-1`, `device-1`, `context-1`, `config-1`, `codegen-1` in `packages/model`;
  `pnpm contracts:generate` writes `contracts/`, `pnpm build` fails if they are stale. Example board
  `examples/sensorboard/sensorboard.pinmap.yaml`.
- M2: `pnpm import:stm32` imports the 16 STM32H743 parts from the `STM32_open_pin_data` submodule
  into `data/stm32h7/` (device files + `pack.yaml` with ST notice), applies reviewed patches (I/O
  structure from DS12110 for every GPIO, peripheral routing rules). Re-import is byte-identical
  (`pnpm import:check`, also a test). `pnpm crosscheck:zephyr`: 0 differences against Zephyr hal_stm32.
- M3: `packages/core` loads boards with source ranges, resolves them against the device file
  (port, index, AF, effective electrical settings), runs all rules (configurable severities,
  per-signal `ignore`) and computes minimal text edits for `assignSignal`, `moveSignal`,
  `removeSignal`, `changePeripheral`, `setProperty`, `setIgnore`, `setReserved`, `setDevice`.
- M4: `pinmapr validate` (text, json, junit, sarif; `--strict`), `pack add|verify`, `schema`
  (device-specific JSON Schema), `export` (context as JSON/YAML). Bundled to `packages/cli/dist/pinmapr.cjs`;
  the CLI test suite also passes against the bundle (`PINMAPR_BIN=...`).
- M5: `pinmapr generate [--check]` with built-in templates (`cpp-header`, `c-defines`,
  `markdown-pinout`), user Liquid templates and external commands; `pinmapr codegen eject`. Strict
  LiquidJS with `pascal`, `snake`, `upper`, `hex`, `pad`. Hash-only headers. The C++ header compiles
  with `g++ -std=c++20 -fsyntax-only` against the stub MCAL. Example generators in Python/Jinja2 and
  CMake. `docs/context.md` and `docs/board-file.md` are generated from the schemas.
- M6: `pinmapr import csv` with mapping profiles (`--init-profile` guesses encoding, delimiter,
  header row, columns, pin style and value maps) and a per-row import report; `pinmapr compare-header`
  with `--accept` for reviewed differences. Interim phase 1 gate met: the generated H743 header passes
  the g++ syntax check and `compare-header` works on a synthetic old header.
- M7: `pinmapr report --format md|html|csv` (all package pins with status; `--assigned-only`,
  `--delimiter`).
- M8: standalone executables (`pnpm compile`, Bun cross-compile for windows-x64, linux-x64,
  linux-arm64), the CLI suite passes against `pinmapr-linux-x64` and `pinmapr.cjs` locally and runs
  without Node on `PATH`; zipped data packs usable directly with `pack add --from`; release assets
  with `SHA256SUMS` (`pnpm release:assets`), draft-release workflow; README quick start.
- M9: VS Code extension `pinmapr-vscode`: diagnostics (on open, debounced on change), completion of
  pins (with status) and functions, hover with pin details, quick fixes (move to free pin, add `init`,
  ignore with reason), commands Validate / Generate / Open Visual Editor / New Board, settings
  `pinmapr.dataPath`, `pinmapr.dataRepo`, `pinmapr.codegenConfig`. 9 integration tests in VS Code 1.100
  under xvfb (`pnpm test:integration`), unit tests for the language logic. F5 debugging via
  `.vscode/launch.json`.
- M10: visual board editor (custom text editor, `priority: option`): signal table with sorting,
  filter and inline editing limited to valid values, signal search with one-click assign/move, inline
  diagnostics; all edits are minimal `WorkspaceEdit`s on the TextDocument (undo, save, split view and git
  work natively). Integration tests edit the example board through webview messages (only the expected
  lines change, comments stay) and rebuild the example board from an empty one.
- M11: live code preview: "pinmapr Generated Files" view with per-generator status, read-only preview
  documents updated from unsaved edits, diff against the committed files, external generators on
  demand (trusted workspaces). **pinmapr: Show Code Preview**. 16 integration tests in total.
- M12: data packs in the extension: New Board wizard (family → device/package → name) over local packs,
  GitHub release assets (VS Code GitHub sign-in for private repositories) and a git sparse checkout of the
  newest tag (Azure Repos); **pinmapr: Upgrade Pack** with a per-board impact report before writing.
- M13: package view in the visual editor: quad packages (LQFP) and ball grids (BGA) drawn from the
  device data, pins coloured by state, click selects, drag moves a signal (valid targets highlighted).
  The webview is tested in headless Chromium (Playwright): rendering, filter/sort, remove, assign and
  move via search, drag in the package view. Screenshots in `docs/images/` (`pnpm screenshots`).
- M14: reproducible VSIX (own packager, ADR 0017), integration tests run against the packaged VSIX in
  CI and the release workflow, VSIX attached to the draft release. `docs/review-guide.md` walks through
  the dev container, F5, editor support, visual editor, code preview and CLI in ~15 minutes;
  screenshots in the README. `pinmapr validate` without arguments validates every board below the
  current directory (as the README promised).

**Phase 2 complete: ready for the owner review** ([review guide](review-guide.md)).

### Polish after the first owner test (2026-12-13)

- Fixed: *Generate* in the Generated Files view failed ("cannot call joinPath on URI without path"):
  view title actions pass a tree-view context object, not a URI. The view now refreshes when generated
  files are written or deleted outside the preview.
- The name is written `pinmapr` everywhere (UI, docs, generated headers).
- Package view: Ctrl+wheel/pinch zoom at the cursor, wheel and background-drag pan, zoom toolbar and
  `+`/`-`/`0`; zoom kept across tabs; the selected signal's possible pins are highlighted; clicking a
  free pin shows what it can do (assign a function there) and reserves/releases pins.
- Signal table: group column empty inside group sections; editable cells say how to edit.
- `docs/showcase.md` (demo script for a machine without Node.js), release notes in
  `docs/release-notes/` used by the release workflow for the draft.

### Second polish round (2026-12-13)

- Core edit operations `renameSignal`, `renameGroup`, `addGroup`, `removeGroup`, `setGroupNote`.
- Visual editor: whole-peripheral assign with pin proposals close together on the package; signal
  inspector (rename, ignore with reason, stop ignoring); group cards (rename, note, add signal, remove,
  collapse); add group; empty-board start card; header with Generate/preview/text buttons; table with
  monospace pins, AF badges, init chips, severity stripes, arrow-key selection; package find, arrow-key
  pin navigation and an info line; light theme checked (`pnpm screenshots` renders both).
- `pinmapr fmt [--check]` (ADR 0018); new rule `i2c-push-pull` with a quick fix.
- Edit operations `moveSignalToGroup` (keeps the signal's comments) and `setDefault`; the inspector
  moves a signal to another or a new group, *Defaults* in the toolbar edits board-level pull, speed
  and output.
- `pinmapr.dataRepo` defaults to `KnoerleMan/pinmapr`, so New Board finds devices without settings.
- Newcomer pass: Get Started walkthrough; New Board opens the visual editor and writes a default
  `pinmapr.codegen.yaml`; Generate without a config offers to create one; no device data offers
  *Choose Data Pack…*; column and default-value tooltips.

### Owner feedback round (2026-12-14)

- Fixed: no dropdown in the visual editor applied anything. VSCode Elements fire `change` without
  bubbling and Svelte delegates `onchange`; all controls now use the `changed` attachment (ADR 0019).
  The browser tests fire non-bubbling events and click real dropdown options.
- Signals are edited in the inspector (name, group, pin, function, pull, speed, output, init, note)
  instead of double-click cell editors; text applies on Enter or blur. Signal notes are editable there
  and shown in the package tooltips; group notes are edited with a click.
- Header: part and package as plain text, underlined *Signals*/*Package* tabs on their own row,
  *Unsaved* marker with **Save**, labeled **Preview code** that opens the preview of the first generated
  file beside the editor (or explains why there is none). Error banner can be dismissed.
- Assigning one function of a peripheral (e.g. `SPI2_SCK` on a pin in the package view) offers
  *Configure all of SPI2…* with that pin kept; after a single assign the offer stays above the search.
- Dev container: optional extra root CAs from `.devcontainer/certs/*.crt` (TLS-inspecting proxies
  broke the GitHub CLI feature download), `node_modules` on a named volume (pnpm failed with `EACCES`
  on the Windows bind mount), `safe.directory` for the bind-mounted workspace and submodule. Rebuilt
  from scratch with the Dev Containers CLI; `pnpm lint`, `pnpm test`, `pnpm build` and
  `pnpm test:integration` pass inside it.
- **Preview code** with several generators asks which file to preview (status per file, or all of
  them).
- Key completion in the YAML text (Ctrl+Space): missing keys of the mapping at the cursor with their
  schema description, also in `{ … }` flow maps and while the YAML does not parse yet; the unassigned
  signals of a group's peripheral as complete entries on free pins; pins under `reserved:`, rule ids
  under `ignore:`. Choosing a key with a value list opens the values right away.

### Documentation round (2026-12-17)

- README rewritten for hardware developers first (why, how it works, VS Code extension, board file),
  then firmware and CI; documentation index by audience.
- User guides in `docs/guide/`: `vscode-extension.md`, `board-file.md` (tutorial), `rules.md` (every
  rule with severity, meaning and quick fix; project configuration; where the data comes from),
  `ci.md` (CLI, generated code, pin report, pipelines).
- New images: `docs/images/workflow.svg` (overview), `yaml-hover.svg`, `yaml-quickfix.svg`,
  `yaml-init.svg` (text editor illustrations whose messages, quick fixes and hover content are taken
  from the real CLI output and extension code) and `pin-report.png` (HTML report of the example
  board).
- `docs/guide/device-data.md` with `docs/images/device-data.svg`: where the device data comes from,
  what the (optional) patches add, how data reaches a project, adding an STM32 part or family, and
  what another vendor needs. Data commands listed in `CONTRIBUTING.md`.
- `docs/presentation/pinmapr-hw.de.md`: Marp slide deck (German, at the owner's request) introducing
  pinmapr to hardware developers, with speaker notes; uses the images in `docs/images/`.

## Known gaps

- The dev container was rebuilt from scratch on 2026-12-14 (Windows host, Docker Desktop, behind a
  TLS-inspecting proxy); all required tools were present and the integration tests ran under `xvfb-run`.
- This container has a display (`DISPLAY=:0`), so `xvfb-run` was not exercised locally; `xauth`, which
  it needs, was missing and is now in the Dockerfile. The Playwright headless Chromium is installed by
  `postCreateCommand` (without `--with-deps`; the Dockerfile's GUI libraries cover it here).
- The owner pushed to GitHub; the CI result was not checked from the dev container (no `gh` login). Azure Pipelines has not run yet.
- `pnpm crosscheck:zephyr` needs network access, so it is not part of `pnpm test`; its report is committed.
- Only STM32H743 parts are imported (ADR 0005).
- The real Excel export and the old header are not available; M6 was built against synthetic samples (ADR 0009).
- The Windows and arm64 executables were only cross-compiled locally; they are tested by the CI jobs, which have not run remotely yet. No code signing.
- VS Code 1.100 sometimes never starts a webview while another webview of the same extension still
  holds the origin's service worker (webview console: "Found unexpected service worker controller").
  Seen in CI and reproducible under heavy CPU load when visual editors open and close in quick
  succession; closing all editors and reopening fixes it. The integration tests do exactly that
  (`waitForVisualEditor`); users who see an empty visual editor can do the same.
- The GitHub and git pack sources are tested against a local HTTP server and a local git repository, not against the real GitHub repository or Azure Repos.

