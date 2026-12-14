# 0019 – Editing signals in the inspector

## Context

Owner feedback on the visual editor (2026-12-14):

- Editing in the signal table did not work at all. VSCode Elements (`vscode-single-select`,
  `vscode-textfield`) dispatch `change` without bubbling, while Svelte 5 delegates `onchange`
  attributes to a listener at the root, so no select handler in the webview ever ran (cells, Defaults,
  group peripheral, inspector group, whole-peripheral pins, Init). The browser tests dispatched a
  bubbling fake event and did not notice.
- Double-click to edit a cell was hard to discover, and it was unclear when a change is applied.
- Notes could only be edited for groups in practice; the signal note cell had the same problem.

## Decision

- `packages/webview/src/events.ts` provides `changed(handler)`, a Svelte attachment that listens to
  `change` on the element itself. Every VSCode Elements control uses `{@attach changed(…)}`; plain
  `onchange` attributes are not used on them. Browser tests fire `change` without bubbling, as the
  real elements do, and the inspector test clicks the real dropdown options.
- Master–detail instead of inline cell editors: clicking a row (or Enter on a focused row) selects the
  signal and the **inspector** edits all of it: name, group, pin, function, pull, speed, output, init
  and note. Dropdowns apply on selection; text fields apply on Enter or when they lose focus, Escape
  restores the current value. The table is read-only and shows everything at a glance.
- The edit operations come from the pure `propertyEdits()` in `logic.ts` (unit-tested), which sends
  nothing when the value does not change, `null` for "board default", and `init: low` when a signal
  becomes `GPIO_Output`.
- The header says when changes are not saved yet (`dirty` host message) and offers **Save**;
  edits still go straight into the TextDocument (ADR 0013), so undo and split view stay as they are.

## Consequences

- No double-click editing any more; spreadsheet-style editing of many cells in a row is slower, but
  every property has one obvious place.
- The `dirty` host message and the `save` command extend the webview protocol (not part of the
  published contracts).
