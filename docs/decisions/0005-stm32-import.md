# 0005 – STM32 import scope and classification

## Context

M2 imports STM32 device data from `STM32_open_pin_data`. Several details were not specified.

## Decision

- **Scope.** The `stm32h7` pack imports `STM32H743*` only (`data/stm32h7/import.yaml` → `include`),
  i.e. 16 parts in 7 packages. Other H7 lines can be added by extending `include`; their I/O
  structure patches are still missing.
- **Part names.** ST files such as `STM32H743A(G-I)Ix.xml` cover several parts; the importer writes one
  device file per part (`STM32H743AGIx.json`, `STM32H743AIIx.json`).
- **Signal kinds.** `af` if the GPIO modes file has an AF macro for the pin/signal; `analog` for ADC,
  DAC, COMP, OPAMP inputs/outputs and VREFBUF; `gpio` for the `GPIO` entry (with its I/O modes);
  everything else is `system` (oscillators, debug defaults, wake-up, tamper, EXTI triggers, VBUS).
- **EVENTOUT (AF15)** is not emitted as a separate signal; it is listed in the GPIO modes only.
- **Traits.** The I/O structure of every H743 GPIO was extracted from DS12110 Rev 11, Table 9, into
  `data/stm32h7/patches/10-h743-io-structure.yaml` (one entry per pin with its PDF page).
  `fiveVoltTolerant` is derived: `FT*` → true, `TT*` → false.
- **Routing rules** per peripheral type are a reviewed patch (`20-peripheral-rules.yaml`).
- **Pack version** lives in `import.yaml`; it is bumped by hand when the data changes, so re-running
  the importer is byte-identical (checked by a test).
- **Cross-checks.** `pnpm crosscheck:zephyr` downloads the Zephyr `hal_stm32` pinctrl files into
  `.cache/` (not committed, not redistributed) and writes `data/stm32h7/crosscheck/zephyr.md`.
  Result for the first import: 0 differences in 16 devices. A unit test spot-checks 19 AF entries
  against DS12110 Table 10.

## Consequences

Data patches fail the import when they become obsolete (e.g. ST fixes a signal that a patch adds), so
fixes are revisited instead of silently piling up.
