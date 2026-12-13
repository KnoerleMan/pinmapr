# 0006 – Validation rules, ranges and edits

## Context

M3 lists the rules and the edit operations but leaves details open.

## Decision

- **Positions** are 1-based line/column plus the 0-based offset (converted to 0-based by the VS Code
  adapter). Diagnostics are sorted by file and position.
- **Extra rules** besides the backlog list: `yaml-syntax`, `schema`, `device-missing`,
  `peripheral-unknown`, `todo`, `ignore-invalid`. `yaml-syntax`, `schema`, `device-missing` and
  `output-init-missing` have a fixed severity (`output-init-missing` follows the "no default for
  outputs" decision); every other severity can be changed (or turned `off`) in `pinmapr.config.yaml`.
  Per-signal `ignore` works for every rule that is reported on a signal.
- **`fiveVolt: true`** is a new optional signal field. Without it `not-5v-tolerant` has nothing to
  check, because the board file has no other voltage information. `FT_a` pins are reported when the
  signal is used in analog mode (DS12110 Table 8).
- **`system-pin`** fires when a pin's vendor label names a different function after reset (e.g.
  `PA13 (JTMS/SWDIO)`, `PC14-OSC32_IN (OSC32_IN)`) and the board uses it for something else.
- **`pin-conflict`** also covers pads that share a port bit (`PC2` and `PC2_C`) unless the use is analog.
- **Partial boards.** A structurally broken signal gets a `schema` diagnostic and is skipped; all
  other rules still run, so the editor stays useful while typing.
- **Schema validation** in `core` uses TypeBox `Value.Errors` (no code generation, so it also runs
  under a strict webview CSP); contract tests use Ajv against the generated JSON Schemas.
- **Edits** are computed as text replacements from node ranges of the `yaml` Document (never
  `doc.toString()`), so untouched text is byte-identical. New signals follow the style used in the
  board (signals as flow maps, groups as block maps, blank line between groups if the file has them).
  Removing a block entry also removes comment lines directly above it; removing the last entry writes
  `{}`. Values are quoted when YAML needs it and also for YAML 1.1 booleans (`yes`, `on`, ...).

## Consequences

The edit engine is a small amount of custom code; its behaviour is pinned by golden diffs in
`test/fixtures/edits/`.

## Addendum (2026-12-13): `i2c-push-pull`

Warning when an I2C line (`I2C<n>_SCL`, `_SDA`, `_SMBA`, also `FMPI2C`) resolves to `output: push-pull`
(explicitly or from `defaults`). Quick fix: *Set output: open-drain*. The visual editor's
whole-peripheral assign writes `output: open-drain` for I2C signals. A CSV import from an old pin list
that only notes "OD" in a comment now shows this warning, which is the point.
