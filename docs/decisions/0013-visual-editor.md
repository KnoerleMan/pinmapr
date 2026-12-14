# 0013 – Visual board editor

## Context

M10: a visual editor for `*.pinmap.yaml` that never becomes a second source of truth.

## Decision

- `CustomTextEditorProvider` `pinmapr.boardEditor`, `priority: "option"`: the text editor stays the
  default; the visual editor is opened with **pinmapr: Open Visual Editor**, the editor title button
  or "Open With…".
- **The TextDocument is the only model.** The host analyzes the document (same cached analysis as the
  language features) and sends a `BoardState` (groups, signals with effective and explicit values,
  reserved pins, diagnostics) plus a `DeviceView` (only when the device file changes). The webview sends
  `edit`/`edits` messages with `EditOperation`s; the host applies them with `core.editBoard` as a
  `WorkspaceEdit`. Several operations from one user action (e.g. move + change function) become one
  replacement of the changed region, so they are one undo step.
- **Protocol** in `packages/model/src/protocol.ts`: TypeBox schemas for webview → host messages,
  checked with `Value.Check` on receipt (invalid messages are ignored and reported to the webview);
  plain TypeScript types for host → webview. `PROTOCOL_VERSION` is checked in the `ready` handshake.
  The webview imports only types and `@pinmapr/model/values` (no TypeBox in the bundle).
- **UI**: Svelte 5 + VSCode Elements (`vscode-single-select`, `vscode-textfield`, `vscode-button`,
  `vscode-badge`) and codicons; plain HTML table styled with VS Code theme variables.
  - Signal table: file order with group header rows (peripheral editable), or flat when sorted by a
    column (click cycles ascending/descending/off); filter across all columns. Editing moved from
    double-click cell editors to the inspector (ADR 0019); its dropdowns are limited to valid values:
    pins offering the function (free first, with
    status), functions of the pin, enumerations with "(default: …)" to remove an explicit value;
    `init` only for outputs. Values inherited from `defaults` are shown in grey.
  - Signal search: type a function, see all pins offering it with mux and status (free highlighted);
    "Assign" creates a signal with suggested group/name (existing group of the peripheral, unique
    name); with a signal selected in the table, the search shows where else it can go ("Move here").
  - Diagnostics: icon per row with the messages as tooltip, board/group-level messages above the table,
    and the Problems panel as for the text editor.
- View logic (filtering, sorting, options, name suggestions) is pure TypeScript in
  `packages/webview/src/logic.ts`, unit-tested with Vitest; components stay thin. `svelte-check
  --fail-on-warnings` runs in the build; a11y warnings about click handlers on VSCode Elements are
  filtered because those elements handle focus and keyboard themselves.
- New groups and `reserved:` entries are written in block style even when the file has `{}` there.

## Consequences

The integration tests drive the editor through the same message handler the webview uses
(`BoardEditorProvider.receive`) after waiting for the real webview's `ready` handshake. Clicks inside the
webview are not automated; the review guide covers them manually.
