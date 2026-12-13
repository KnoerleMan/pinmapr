# Phase 2 backlog – VS Code extension

Goal: a visual editor that lets the HW team maintain a board without touching YAML, on top of the
phase 1 core. Keep the scope tight: signal table and signal search first, package view last.

**Gate:** the example board can be created and maintained end to end in the UI (scripted
integration test), and `docs/review-guide.md` lets a reviewer try everything in under 15 minutes.

## M9 – Extension skeleton and text editor support

- `packages/vscode` (extension host) and `packages/webview` (Svelte 5 + VSCode Elements), bundled with esbuild.
- Language features for `*.pinmap.yaml` directly via the VS Code API (no language server yet):
  diagnostics from `core` (on open and change, debounced), completion of pin names and functions
  from the vendored device file, hover with pin details (position, traits, all signals),
  quick fixes (move to a free pin that offers the signal, add missing `init`, add `ignore` with reason).
- Commands: `pinmapr: Validate`, `pinmapr: Generate`, `pinmapr: Open Visual Editor`, `pinmapr: New Board`.
- Settings: `pinmapr.dataRepo`, `pinmapr.dataPath`, `pinmapr.codegenConfig`.

Acceptance: integration tests (@vscode/test-electron under xvfb) for diagnostics, completion and quick fixes.

## M10 – Visual editor (custom editor)

- `CustomTextEditorProvider` for `*.pinmap.yaml` with `priority: "option"`; the text editor stays default.
- The TextDocument is the only model. The webview only renders and sends operations
  (`assignSignal`, `moveSignal`, `removeSignal`, `changePeripheral`, `setProperty`); the extension
  host applies them as minimal `WorkspaceEdit`s via `core`. Undo/redo, save, split view and git work natively.
- Typed message protocol between host and webview, defined in `packages/model`.
- Signal table: group, logical name, pin, function, AF, pull, speed, output type, init, note;
  sortable, filterable, inline editing with dropdowns limited to valid values.
- Signal search: "where can USART2_TX go?" lists all pins offering the signal, free ones highlighted;
  one click assigns.
- Diagnostics shown inline in the table and in the Problems panel.

Acceptance: integration test edits the example board only through webview messages; the resulting YAML
diff touches only the expected lines and keeps comments.

## M11 – Code preview

- Side panel renders all generators from `pinmapr.codegen.yaml` live (built-in and user Liquid templates
  in the webview; external `command:` generators on demand).
- Diff view between preview and the committed generated file.

## M12 – Data packs from the extension

- `pinmapr: New Board` wizard: choose vendor family, device and package; vendors the device file.
- Sources in this order: local `pinmapr.dataPath`; GitHub Release assets (authenticate with the VS Code
  GitHub session when the repo is private); git sparse checkout of the pack tag as fallback
  (works for GitHub and Azure Repos with existing git credentials).
- `pinmapr: Upgrade Pack` shows the per-board impact before writing.

## M13 – Package view (last)

- SVG for LQFP/QFN (pins around the body by position) and BGA (grid); pins colored by state
  (free, assigned, reserved, conflict). Click selects the pin in the table; drag a signal to another pin
  to reassign (valid targets highlighted).

## M14 – Packaging and review

- VSIX via `@vscode/vsce`, published as a GitHub Release asset by the release workflow.
- `docs/review-guide.md`: open the repo in the dev container, run the extension (F5), open the example
  board, walk through table, search, quick fixes, code preview; plus the CLI basics.
- Screenshots or a short GIF of the main flows in the README.
