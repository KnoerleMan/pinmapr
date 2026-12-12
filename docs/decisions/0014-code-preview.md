# 0014 – Code preview

## Context

M11: preview all generators of `pinmapr.codegen.yaml` live while the board is edited, and diff the
preview against the committed generated files.

## Decision

- **Native VS Code UI instead of a second webview**: a tree view "PinmapR Generated Files" in the
  Explorer lists every generator with its status (`up to date`, `out of date`, `missing`, `not run`).
  Each output has a read-only, live-updating preview document (`pinmapr-preview:` URIs with the real
  file path, so syntax highlighting matches) and "Compare with Committed File" opens VS Code's own diff
  editor. Clicking an out-of-date entry opens the diff directly.
- **Rendering happens in the extension host**, not in the webview: `codegen` is pure, so the host
  renders with exactly the code the CLI and **PinmapR: Generate** use (`generation.ts` → `generateAll`),
  from the unsaved board text, 300 ms after each analysis. This avoids a second copy of LiquidJS in the
  webview bundle and guarantees that preview and `generate --check` agree. (The backlog suggested
  rendering in the webview; the result for the user is the same.)
- **External generators** (`command:`) run only on request ("Run External Generator", trusted
  workspaces only); once requested they re-run on each refresh until the window reloads.
- The preview follows the project of the active board (text or visual editor), or the only board in
  the workspace. A board with errors shows the error instead of stale output.

## Consequences

No extra webview to maintain; the diff, search and copy features of VS Code apply to the preview.
