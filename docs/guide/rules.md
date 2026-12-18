# What pinmapr checks

pinmapr checks the board file against the vendor's pin data. It runs the same checks in three
places:

- in the VS Code text editor and the visual editor, while you type,
- with `pinmapr validate` on your machine,
- in CI on every commit.

Every finding has a rule id, a severity, a message and the exact line and column in the YAML file.

![Problems while typing: squiggles, quick fixes and the Problems panel](../images/yaml-quickfix.svg)

## Rules

**Errors** make `pinmapr validate` fail. **Warnings** are reported but do not fail it (unless you use
`--strict`). The *Quick fix* column lists what the VS Code extension offers on **Ctrl+.**.

### Pins and functions

| Rule | Severity | What it means | Quick fix |
| --- | --- | --- | --- |
| `pin-conflict` | error | Two or more signals use the same pin. Also reported when two pads share one port bit (for example `PC2` and `PC2_C`) and are not both analog. | move to a free pin |
| `pin-unknown` | error | The pin does not exist on this device and package. | move to a free pin |
| `signal-unavailable` | error | The pin does not offer this function. The message lists the pins that do, and which of them are free. | move to a free pin |
| `reserved-used` | error | A signal uses a pin from `reserved:`. | move to a free pin |
| `system-pin` | warning | The pin has a system function after reset (SWD/JTAG debug, oscillator), and the assignment disables it. | move to a free pin |
| `not-5v-tolerant` | error | A signal marked `fiveVolt: true` is on a pin that is not 5 V tolerant (or not in analog mode). | move to a free pin |

### Electrical settings

| Rule | Severity | What it means | Quick fix |
| --- | --- | --- | --- |
| `output-init-missing` | error, fixed | A `GPIO_Output` has no `init: low` or `init: high`. There is no default by design. | add `init: low` / `init: high` |
| `i2c-push-pull` | warning | An I2C line (SCL, SDA, SMBA) is push-pull. The bus needs open-drain. | set `output: open-drain` |

### Peripherals

| Rule | Severity | What it means | Quick fix |
| --- | --- | --- | --- |
| `peripheral-unknown` | error | The group's `peripheral:` does not exist on the device. | |
| `peripheral-split` | error | A signal uses another instance than its group declares, for example `USART2_TX` in a `USART1` group. | |
| `peripheral-incomplete` | warning | A signal the peripheral needs is missing, for example an SPI without SCK. | |

### File and data

| Rule | Severity | What it means | Quick fix |
| --- | --- | --- | --- |
| `yaml-syntax` | error, fixed | The file is not valid YAML. | |
| `schema` | error, fixed | A key or value is not allowed by the board format. | |
| `device-missing` | error, fixed | The device file in `.pinmapr/devices/` is missing or invalid. | |
| `pack-integrity` | error | The device file does not match `device.integrity`: it was changed, or another pack version was copied in. | |
| `naming` | warning | A group or signal name breaks the naming pattern, or two names produce the same identifier in generated code. | |
| `todo` | warning | A pin or function is still `TODO`. | |
| `ignore-invalid` | warning | An `ignore:` entry names a rule that does not exist. | |

"fixed" means the severity cannot be changed in the project configuration.

## Ignoring a rule for one signal

Every rule that is reported on a signal can be ignored for that signal. A reason is required:

```yaml
test_led:
  pin: PA13
  function: GPIO_Output
  init: low
  ignore:
    system-pin: SWD is not used on this board; PA13 drives the test LED
```

The reason stays in the board file, so it is visible in the review and in `git blame`. Prefer this
to switching a rule off for the whole project.

## Project configuration

`pinmapr.config.yaml` in the project root (next to `.pinmapr/`) can change severities and naming
patterns for all boards of the project:

```yaml
schema: pinmapr/config-1
rules:
  system-pin: error       # error, warning, info or off
  todo: off
naming:
  group: '^[a-z][a-z0-9_]*$'    # default
  signal: '^[a-z][a-z0-9_]*$'   # default
```

The rules marked *fixed* above cannot be changed. That includes `output-init-missing`.

## Where the data comes from

The checks are only as good as the device data, so the data is handled with care:

- The pin and mux data comes from STMicroelectronics' own `STM32_open_pin_data` (BSD-3-Clause).
  All 16 STM32H743 parts are imported.
- Corrections and additions, such as the I/O structure and 5 V tolerance of every pin from the
  datasheet DS12110, are reviewed YAML patches with a source reference (document, revision, page).
  They are applied again on every import.
- A re-import produces byte-identical files, which is checked in the tests. A cross-check against
  Zephyr's `hal_stm32` pin data finds 0 differences.
- Each board project keeps its own copy of the device file, with a sha256 checksum. An update only
  happens on purpose, with **pinmapr: Upgrade Pack** or `pinmapr pack add`, and shows its impact
  first.

If you think a pin is described wrongly, hover over it to see what the data says, and open an
issue with the datasheet page. More in [Device data](device-data.md), including how a new MCU is
added.
