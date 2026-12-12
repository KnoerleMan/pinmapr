# 0003 – Board file format details (`pinmapr/board-1`)

## Context

The backlog lists the board file features (`schema`, `board`, `device {part, pack, integrity}`,
`defaults`, `reserved`, `groups {peripheral?, signals}`, signal fields) but not their exact shape.

## Decision

- `function` is always the full vendor signal name as in the datasheet (`USART1_TX`, `ADC1_INP10`) or one
  of `GPIO_Input`, `GPIO_Output`, `GPIO_Analog`, `GPIO_EXTI`. No shorthand relative to the group's
  peripheral: the file reads like the datasheet and `grep` finds every use of a signal.
- `peripheral` on a group is optional and only enables the peripheral rules.
- `pin` and `function` are required. The literal `TODO` marks an open decision (used by `import csv`).
- Electrical enums: `pull: none|up|down`, `speed: low|medium|high|very-high`,
  `output: push-pull|open-drain`, `init: low|high`.
- `ignore` is a map from rule id to a non-empty reason.
- `reserved` is a map from pin to reason.
- `device.integrity` is `sha256:<64 hex>` of the vendored device file, so it can be checked with `sha256sum`.
- `device.pack` is `<pack>@<YYYY.MM.patch>`.
- `board.designator` holds the schematic reference of the MCU (phase 3).
- Group and signal keys are logical names (`^[A-Za-z][A-Za-z0-9_]*$`); the `naming` rule can enforce a
  stricter project convention.

## Consequences

`changePeripheral` rewrites every `function` value of the group (one minimal edit per line) instead of
a single line. In exchange, signal names in the file are unambiguous without context.
