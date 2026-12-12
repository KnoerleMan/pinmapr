# 0010 – Pin reports

## Context

M7 asks for a pin table in markdown, HTML and CSV.

## Decision

- One row per **package pin** in package order (free, reserved and supply pins included), so the
  report doubles as a review sheet for the HW team; `--assigned-only` reduces it to used pins.
- Columns: pin, position, type, status, signal, function, AF, mode, pull, speed, output, init, note.
  Electrical columns are left empty where they do not apply (e.g. speed for inputs, pull for analog).
- Reports are rendered from the generator context, so they need a board without errors (like
  `generate`) and carry the inputs hash, not a date.
- HTML is a single self-contained file (inline CSS, light and dark mode, no scripts). CSV is UTF-8
  without BOM, RFC 4180 quoting, delimiter selectable (`--delimiter ';'` for German Excel).

## Consequences

The same rows can later back the webview's table export without new code.
