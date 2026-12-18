# pinmapr

**Pin planning for microcontroller boards, in one YAML file and in VS Code.**

pinmapr keeps a board's pin plan in a plain YAML file in git, checks it against the vendor's pin
data while you type, and generates the firmware's pin header and the pin list from it.

![The pinmapr visual editor in VS Code: the LQFP144 package with assigned, reserved and free pins](docs/images/editor-package.png)

> Status: in development, STM32H743 supported. See [docs/progress.md](docs/progress.md).

## Why

| Without pinmapr | With pinmapr |
| --- | --- |
| The pin list is an Excel sheet. Changes are hard to review and nobody knows who changed what. | One text file per board in git. A pin change is a one-line diff in a pull request. |
| Wrong alternate functions, double-used pins or a push-pull I2C line are found at bring-up. | They are found **while typing**, checked against ST's pin data, with a quick fix. |
| "Which pins can carry `USART2_TX`?" means searching the datasheet. | Hover a pin or search a function: every option with its AF number and whether it is free. |
| Somebody copies the pin list into a header by hand. | `pins.hpp`, `pins.h` and the pinout are generated. CI fails if they are out of date. |
| Outputs start in whatever state the init code happens to choose. | Every output must declare `init: low` or `init: high`. There is no default. |

## How it works

![The hardware developer edits one board file in VS Code; it is checked against the device data; code and reports are generated from it and CI checks every commit](docs/images/workflow.svg)

1. **Device data.** ST's open pin data for the STM32H743, imported, reviewed and extended with
   datasheet references. Each project keeps its own copy with a checksum, so everything works
   offline and nothing changes by accident ([details and adding an MCU](docs/guide/device-data.md)).
2. **The board file.** `sensorboard.pinmap.yaml` holds the groups, signals, pins and electrical
   settings. Hardware maintains it and firmware uses it.
3. **The VS Code extension** checks and edits it, as text or visually.
4. **Generated files** and **CI** make the firmware follow the board file.

pinmapr is **not** a CubeMX replacement. It does not configure clocks, peripheral parameters,
middleware, DMA or interrupts, and it does not generate projects. It does one thing: which signal
goes to which pin, with which electrical settings, and the code and documentation derived from that.

## For hardware developers: the VS Code extension

Install `pinmapr-vscode-<version>.vsix` from the release with **Extensions: Install from VSIX…**.
It brings its own copy of pinmapr. You need no command line tools.

### Plan visually

The visual editor shows all signals grouped by function. Click a signal to edit it in the
inspector, where the dropdowns offer only valid pins and values. The signal search answers "where
can this go?" with every possible pin, its AF number and whether it is free.

![Signal table, inspector and signal search](docs/images/editor-search.png)

**Assign a whole peripheral in one step.** Type `spi2`, and pinmapr proposes free pins for SCK,
MISO and MOSI, close together on the package. Change one pin and the others adapt.

![Assigning the whole SPI2: proposed pins are purple in the package view](docs/images/editor-peripheral.png)

In the **package view**, drag a signal to another pin, click a free pin to see everything it can
do, reserve pins for test points, and zoom into large packages.

### Or type YAML, with help

The text editor stays the default. Hover a pin to see its position, 5 V tolerance and all of its
functions:

![Hover over PA9 in the board file](docs/images/yaml-hover.svg)

Problems appear while you type. **Ctrl+.** offers a fix. Here, pinmapr offers to move a
conflicting signal to a free pin that offers the same function:

![A pin conflict with quick fixes and the Problems panel](docs/images/yaml-quickfix.svg)

Both views edit the same file. Every change is a small text edit, so comments, undo and git diffs
stay clean.

**→ [Extension guide](docs/guide/vscode-extension.md)** with all features, settings and shortcuts.

## The board file

```yaml
# Sensor board, rev B: pin plan for the STM32H743 in LQFP144.
schema: pinmapr/board-1

board: { name: sensorboard, revision: B, designator: U1 }
device: { part: STM32H743ZITx, pack: stm32h7@2026.12.0, integrity: sha256:c3c5… }

defaults: { pull: none, speed: low, output: push-pull }

reserved:
  PA13: SWD debug (SWDIO)
  PH0: HSE crystal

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

  ui:
    signals:
      led_status: { pin: PE1, function: GPIO_Output, init: low }
      button: { pin: PC13, function: GPIO_Input, pull: up }
```

You never write AF numbers. They come from the device data. Open decisions can be written as
`TODO`, and exceptions are documented next to the pin (`ignore:` with a reason).

**→ [Writing a board file](docs/guide/board-file.md)** · [What pinmapr checks](docs/guide/rules.md) ·
[Field reference](docs/board-file.md) · [Full example](examples/sensorboard/sensorboard.pinmap.yaml)

## For firmware developers and CI

The `pinmapr` command line tool is a single executable for Windows and Linux. It needs no Node.js
or Python and no network access.

```sh
pinmapr validate              # all boards below the current directory
pinmapr pack verify           # device data unchanged
pinmapr generate --check      # generated files up to date
pinmapr report sensorboard.pinmap.yaml --format html -o pins.html
```

The generated header uses the pin names from the board file, contains only a hash of its inputs
(no date or tool version) and can be changed with your own templates:

```cpp
using PA9 = mcal::gpio::AlternatePin<GPIOA, 9, mcal::gpio::Speed::Low, mcal::gpio::Type::PushPull, mcal::gpio::Pull::None, 7>;  // debug_uart.tx: USART1_TX
using DebugUartTx = PA9;
```

**→ [Firmware and CI guide](docs/guide/ci.md)** · [Code generation](docs/codegen.md) ·
[GitHub Actions](examples/ci/github-actions.yml) · [Azure Pipelines](examples/ci/azure-pipelines.yml)

## Quick start

1. From the GitHub release, download the VSIX, the executable for your machine
   (`pinmapr-windows-x64.exe`, `pinmapr-linux-x64` or `pinmapr-linux-arm64`), the data pack
   (`pinmapr-data-stm32h7-<version>.zip`) and `SHA256SUMS`. Check the downloads against
   `SHA256SUMS`.
2. Install the VSIX in VS Code, open your project folder and run **pinmapr: New Board**. It copies the
   device data into `.pinmapr/devices/`, writes the board file and a `pinmapr.codegen.yaml`, and
   opens the visual editor.
   Without VS Code: `pinmapr pack add STM32H743ZITx --from pinmapr-data-stm32h7-<version>.zip`.
3. Plan the pins, then click **Generate** (or run `pinmapr generate`). Commit the board file,
   `.pinmapr/` and the generated files.
4. Add `validate`, `pack verify` and `generate --check` to CI.

Coming from an Excel pin list? See [examples/migration](examples/migration/README.md).

## Documentation

| For | Document |
| --- | --- |
| Hardware developers | [VS Code extension](docs/guide/vscode-extension.md) · [Writing a board file](docs/guide/board-file.md) · [What pinmapr checks](docs/guide/rules.md) |
| Firmware developers | [Firmware and CI](docs/guide/ci.md) · [Code generation](docs/codegen.md) · [Generator context](docs/context.md) |
| Reference | [Board file fields](docs/board-file.md) · [Device data and new MCUs](docs/guide/device-data.md) · [JSON Schemas](contracts/) · [Design decisions](docs/decisions/) |
| Trying it out | [15-minute showcase](docs/showcase.md) · [Example board](examples/sensorboard/) · [Excel migration](examples/migration/README.md) · [Slides for hardware teams (German, Marp)](docs/presentation/pinmapr-hw.de.md) |
| Contributors | [CONTRIBUTING.md](CONTRIBUTING.md) · [Review guide](docs/review-guide.md) · [Progress](docs/progress.md) |

## Ownership of your files

pinmapr is MIT licensed (see [LICENSE](LICENSE)). Board files you write and code pinmapr generates
for you belong to you; pinmapr places no license terms on them.

## Development

All development happens in the dev container. See [CONTRIBUTING.md](CONTRIBUTING.md); a guided tour
of the features is in [docs/review-guide.md](docs/review-guide.md).
