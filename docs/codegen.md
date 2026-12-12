# Code generation

PinmapR generates code and documentation from a board file. Generated files are committed; CI runs
`pinmapr generate --check`, which fails when any generated file is missing or differs from what the
current inputs produce.

## `pinmapr.codegen.yaml`

```yaml
schema: pinmapr/codegen-1
board: sensorboard.pinmap.yaml          # relative to this file
generators:
  - template: cpp-header                # built-in template
    output: generated/pins.hpp
    options: { namespace: board::pins } # optional, see the template's defaults
  - template: templates/my.liquid       # your own Liquid template (relative path)
    output: generated/my.h
  - command: python3 gen.py {context} {output}   # external generator
    output: generated/table.h
```

Every generator has exactly one of `template` and `command`. Paths are relative to the codegen file.
Schema: [`contracts/codegen-1.schema.json`](../contracts/codegen-1.schema.json).

## Three levels, one interface

All generators receive the same context, `pinmapr-context/1`, documented field by field in
[context.md](context.md).

1. **Built-in templates** — `cpp-header`, `c-defines`, `markdown-pinout`.
2. **Your Liquid templates** — start from a built-in one with
   `pinmapr codegen eject cpp-header` (writes `templates/cpp-header.liquid`).
3. **External commands** — anything that reads JSON. `{context}` is replaced by the (quoted) path of a
   JSON file with the context plus `options`, `{output}` by the (quoted) path to write. The command runs
   in the directory of the codegen file through the system shell. Examples:
   [Python + Jinja2](../examples/generators/python) and [CMake `string(JSON)`](../examples/generators/cmake),
   wired up in [`examples/sensorboard/pinmapr.codegen.external.yaml`](../examples/sensorboard/pinmapr.codegen.external.yaml).

## Liquid

Templates use [LiquidJS](https://liquidjs.com/) with `strictVariables` and `strictFilters`: a typo in a
variable or filter name is an error, not an empty string.

Extra filters:

| Filter | Example | Result |
| --- | --- | --- |
| `pascal` | `{{ "debug_uart.tx" \| pascal }}` | `DebugUartTx` |
| `snake` | `{{ "DebugUart.tx" \| snake }}` | `debug_uart_tx` |
| `upper` | `{{ "pa9" \| upper }}` | `PA9` |
| `hex` | `{{ 9 \| hex: 2 }}` | `0x09` |
| `pad` | `{{ "PA9" \| pad: 6 }}` / `{{ "9" \| pad: 3, "right" }}` | `PA9   ` / `  9` |

Templates declare option defaults in their leading comment:

```liquid
{%- comment -%}
pinmapr-options: {"namespace": "board::pins", "include": "mcal/gpio.hpp", "aliases": true}
{%- endcomment -%}
```

`options` in the template is these defaults overridden by `options:` from the codegen file.

## The inputs hash

Generated files carry only a hash of their inputs (`{{ hash }}`), never a tool version or a date.
The hash covers the board file, the vendored device file, the template text (or the command line) and
the effective options, with line endings normalized. Any change to an input therefore makes
`generate --check` fail until the files are regenerated.

## The C++ header and the MCAL

`cpp-header` emits one alias per pin, assuming this MCAL API (an assumption until the real signature is
known; see ADR 0008):

```cpp
using PA9 = mcal::gpio::AlternatePin<GPIOA, 9, Speed, Type, Pull, AF>;
using PE1 = mcal::gpio::OutputPin<GPIOE, 1, Speed, Type, Pull, Level>;
using PC13 = mcal::gpio::InputPin<GPIOC, 13, Pull>;
using PC0 = mcal::gpio::AnalogPin<GPIOC, 0>;
```

plus logical names (`using DebugUartTx = PA9;`). If your MCAL differs, eject the template and adapt it.
Tests compile the header with `g++ -std=c++20 -fsyntax-only` against the stub in
`test/fixtures/mcal/include/mcal/gpio.hpp`.
