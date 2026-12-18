# Writing a board file

A board file describes the pin plan of one board: which signal goes to which pin, with which
electrical settings. It is a plain YAML file named `<board>.pinmap.yaml`, stored in git next to
the schematic or the firmware.

The hardware team maintains it and the firmware uses it. pinmapr checks it against the vendor's
pin data and generates the pin header and the pin list from it.

You can write it by hand in any editor. The [VS Code extension](vscode-extension.md) adds checks
while you type, completion and a visual editor. This page explains the format with the example
board [`examples/sensorboard`](../../examples/sensorboard/sensorboard.pinmap.yaml). The full field
reference is in [../board-file.md](../board-file.md).

## A complete example

```yaml
# Sensor board, rev B: pin plan for the STM32H743 in LQFP144.
schema: pinmapr/board-1

board:
  name: sensorboard
  revision: B
  designator: U1            # the MCU in the schematic
  description: Example board for pinmapr

device:
  part: STM32H743ZITx
  pack: stm32h7@2026.12.0
  integrity: sha256:c3c55db6…   # written by pinmapr, do not edit

defaults:                   # apply to every signal unless it says otherwise
  pull: none
  speed: low
  output: push-pull

reserved:                   # pins nobody may use, with the reason
  PA13: SWD debug (SWDIO)
  PA14: SWD debug (SWCLK)
  PH0: HSE crystal
  PH1: HSE crystal

groups:
  debug_uart:
    peripheral: USART1
    signals:
      tx: { pin: PA9, function: USART1_TX }
      rx: { pin: PA10, function: USART1_RX, pull: up }

  sensor_i2c:
    peripheral: I2C1
    note: External 2k2 pull-ups on the board
    signals:
      scl: { pin: PB8, function: I2C1_SCL, output: open-drain }
      sda: { pin: PB9, function: I2C1_SDA, output: open-drain }

  imu_spi:
    peripheral: SPI1
    signals:
      sck: { pin: PA5, function: SPI1_SCK, speed: high }
      miso: { pin: PA6, function: SPI1_MISO, speed: high }
      mosi: { pin: PD7, function: SPI1_MOSI, speed: high }
      cs:
        pin: PD14
        function: GPIO_Output
        init: high # chip select is active low
        speed: medium

  ui:
    signals:
      led_status: { pin: PE1, function: GPIO_Output, init: low }
      button: { pin: PC13, function: GPIO_Input, pull: up }
```

The same board in the visual editor:

![The example board in the visual editor](../images/editor-table.png)

## The sections

| Section | What it holds | Who writes it |
| --- | --- | --- |
| `schema` | Always `pinmapr/board-1` | you, once |
| `board` | Name, revision, schematic designator of the MCU (`U1`), description | you |
| `device` | Part number, data pack version and checksum of the device file | **New Board** or `pinmapr pack add` |
| `defaults` | Board-wide `pull`, `speed` and `output` | you |
| `reserved` | Pins that must stay free, each with a reason | you |
| `groups` | The signals, grouped by function | you |

### Groups and signals

A **group** collects the signals that belong together, usually one peripheral instance:
`debug_uart`, `sensor_i2c`, `imu_spi`. A group can declare its `peripheral` (`USART1`, `I2C1`,
`SPI1`). pinmapr then checks that all its signals use that instance and that no required signal is
missing. For example, an SPI without SCK is reported. Groups without a peripheral (like `ui` or
`analog`) are fine for GPIOs and analog signals.

Each **signal** has a logical name (`tx`, `scl`, `led_status`) and at least a `pin` and a `function`:

| Key | Values | Notes |
| --- | --- | --- |
| `pin` | `PA9`, `PD14`, … or `TODO` | as in the datasheet |
| `function` | `USART1_TX`, `ADC1_INP10`, `DAC1_OUT1`, … or `GPIO_Input`, `GPIO_Output`, `GPIO_Analog`, `GPIO_EXTI`, or `TODO` | the vendor's signal name; the AF number is looked up for you |
| `init` | `low`, `high` | **required for every `GPIO_Output`**, see below |
| `pull` | `none`, `up`, `down` | internal pull resistor |
| `speed` | `low`, `medium`, `high`, `very-high` | slew rate |
| `output` | `push-pull`, `open-drain` | driver type; I2C needs `open-drain` |
| `fiveVolt` | `true` | the net carries 5 V; enables the 5 V tolerance check for this pin |
| `note` | free text | appears in the visual editor, reports and generated code |
| `ignore` | `{ <rule>: <reason> }` | suppress one check for this signal, with a reason |

You never write AF numbers. pinmapr looks them up in the device data, so a typo cannot slip in.

A signal can be written on one line (`{ pin: PA9, function: USART1_TX }`) or as a block (like `cs`
above). Both mean the same. Use whichever is easier to read.

### Outputs must declare their reset level

```yaml
led_status: { pin: PE1, function: GPIO_Output, init: low }
```

There is no default for `init`. Every output has to state whether it starts `low` or `high` after
the firmware configures it. A wrong default level can enable a load, select a chip or reset a
peripheral, so pinmapr reports a missing `init` as an error.

### Defaults

`defaults` sets `pull`, `speed` and `output` for the whole board. A signal only lists what is
different. In the visual editor, inherited values are shown dimmed, so you can tell them apart
from explicit ones.

### Reserved pins

```yaml
reserved:
  PA13: SWD debug (SWDIO)
  PH0: HSE crystal
```

A signal on a reserved pin is an error. The reason appears in the pin list, the hover and the
package view. In the visual editor, you can reserve a free pin with one click in the package view.

### Open decisions: `TODO`

During planning, some pins are not decided yet. Write `TODO` and keep going:

```yaml
sensor_irq: { pin: TODO, function: GPIO_EXTI, pull: up }
```

Every `TODO` is a warning, so it shows up in the Problems panel and in CI until it is resolved.

### Exceptions with a reason

Sometimes a check is right in general but not for your board. For example, you may use a debug
pin as a GPIO on purpose. Do not turn the rule off for everyone. Ignore it for this one signal and
write down why:

```yaml
test_led:
  pin: PA13
  function: GPIO_Output
  init: low
  ignore:
    system-pin: SWD is not used on this board; PA13 drives the test LED
```

The reason stays in the file, so reviewers see it next to the pin. The quick fix *Ignore … (with
reason)* writes this entry for you. All rules are listed in [rules.md](rules.md).

## Comments, order and diffs

- **Comments and blank lines are kept.** pinmapr never rewrites the whole file. Every change from
  the visual editor, a quick fix or the CLI is a small text edit at one place. Write as many
  comments as you like: why a pin was chosen, what the net is called in the schematic, what is still
  open.
- **The order of groups and signals is yours.** pinmapr never sorts them.
- **Key order inside a signal** (`pin`, `function`, `init`, `pull`, …) can be checked with
  `pinmapr fmt --check` and fixed with `pinmapr fmt`, if your team wants a consistent style. This
  check is optional.

Because the file is plain text, a pin change in a pull request looks like this:

```diff
   debug_uart:
     peripheral: USART1
     signals:
       tx: { pin: PA9, function: USART1_TX }
-      rx: { pin: PA10, function: USART1_RX, pull: up }
+      rx: { pin: PB7, function: USART1_RX, pull: up }
```

Everyone can review this, comment on it and trace it back later with `git blame`. An Excel sheet
cannot do that.

## Naming

Group and signal names are lowercase with underscores by default (`debug_uart`, `led_status`).
The generated code turns them into identifiers such as `DebugUartTx` or `UiLedStatus`. If two names
would produce the same identifier, pinmapr reports it. A project can set its own naming pattern in
`pinmapr.config.yaml` (see [rules.md](rules.md#project-configuration)).

## Coming from Excel

If your pin list lives in Excel, export it as CSV and import it with
`pinmapr import csv`. Every row ends up either in the board file or, with a reason, in an import
report. See [examples/migration](../../examples/migration/README.md).

## The device file

`device.pack` and `device.integrity` refer to a copy of the vendor data in
`.pinmapr/devices/<part>.json`. **New Board** or `pinmapr pack add` writes it. Commit it together
with the board file. Then every colleague and every CI run checks against exactly the same data,
without network access. If someone changes the copy, the `pack-integrity` check fails.
