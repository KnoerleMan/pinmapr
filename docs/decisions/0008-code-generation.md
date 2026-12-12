# 0008 – Code generation details

## Context

M5 specifies the three generator levels, LiquidJS with strict settings, a set of filters, the built-in
templates and a hash-only header. The MCAL signature is unknown (CLAUDE.md, open points).

## Decision

- **MCAL assumption** as in CLAUDE.md. `InputPin<Port, Index, Pull>` (also for EXTI inputs) and
  `AnalogPin<Port, Index>` were not specified and are assumed. Ports are written as `GPIOA` … and are
  types in the stub. Pins with a `system` function get a comment instead of an alias. The assumption
  lives only in `packages/codegen/templates/cpp-header.liquid` and the stub header.
- **Option defaults** are declared inside the template (`pinmapr-options: {...}`), so ejected and user
  templates carry their own defaults and `strictVariables` can stay on.
- **Hash inputs**: board text, device text, template text (or command line) and effective options,
  CRLF normalized to LF, combined with `hashInputs` (sorted, length-prefixed). The template *text*
  counts, not its path: ejecting a built-in template without changes keeps the output identical.
- **External commands** run through the system shell in the codegen file's directory. They always write
  to a scratch file; `generate` then compares (`--check`) or copies the result, so `--check` never
  modifies the working tree. `{context}`/`{output}` are substituted as double-quoted paths.
- **`generate` and `export` refuse boards with errors** (warnings are fine).
- **Generated output** is LF with exactly one trailing newline; comparisons ignore CRLF so a Windows
  checkout with `autocrlf` does not fail `--check`.
- The example's main `pinmapr.codegen.yaml` uses built-in templates only, so `generate --check` works
  on a machine with just the executable; external generators live in `pinmapr.codegen.external.yaml`.
- The dev container gains `cmake` (Dockerfile) and Jinja2 (`postCreateCommand`) for the example
  generators; their tests are skipped when the tools are missing.

## Consequences

Changing the MCAL API means editing one template and the stub; the rest of the pipeline is unaffected.
