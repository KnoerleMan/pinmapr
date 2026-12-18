# Device data

Every check, hover, completion and generated AF number in pinmapr comes from one place: the
**device file** of the microcontroller. This page explains where that data comes from, what the
reviewed patches add, how the data gets into a project, and how to add a new MCU.

![Where the device data comes from: ST's pin data and optional reviewed patches are imported into a data pack; each project keeps its own copy of one device file](../images/device-data.svg)

## In short

- The pin and mux data is **STMicroelectronics' own** [`STM32_open_pin_data`](https://github.com/STMicroelectronics/STM32_open_pin_data)
  (BSD-3-Clause), a git submodule in `sources/`.
- `pnpm import:stm32` turns it into one normalized JSON file per part number in `data/<pack>/devices/`.
- **Reviewed patches** add what ST's data does not contain (I/O structure and 5 V tolerance,
  peripheral routing rules). They are optional: they make the checks and hints better, but the
  import works without them.
- A data pack is released as a zip. A project copies the one device file it needs into
  `.pinmapr/devices/`, pinned by a sha256 in the board file.

## What a device file contains

One file per part number and package, for example `data/stm32h7/devices/STM32H743ZITx.json`
(format `pinmapr/device-1`, see [ADR 0004](../decisions/0004-device-file-format.md) and the schema in
[`contracts/`](../../contracts/)). A shortened pin:

```json
{
  "name": "PA9",
  "position": "101",
  "type": "io",
  "port": "A",
  "index": 9,
  "traits": { "ioStructure": "FT_u", "fiveVoltTolerant": true },
  "signals": [
    { "name": "USART1_TX", "kind": "af", "af": 7, "peripheral": "USART1" },
    { "name": "TIM1_CH2", "kind": "af", "af": 1, "peripheral": "TIM1" },
    { "name": "GPIO", "kind": "gpio", "modes": ["input", "output", "analog", "eventout", "exti"] }
  ]
}
```

| Part | Content | From |
| --- | --- | --- |
| `pins[]` | every pin in package order: name, package position (`101`, `A3`), type, port and index | ST |
| `pins[].signals[]` | every function of the pin: `af` with its AF number, `analog`, `gpio`, `system` | ST |
| `pins[].traits` | I/O structure (`FT_u`, `TT_a`, …) and 5 V tolerance | patch |
| `peripherals` | every peripheral instance with its type; for some types the signals it needs (`requires`) | ST + patch |
| `source` | dataset, commit, input files, license, applied patch ids | importer |

The files are generated and never edited by hand. They are written with sorted keys, so a
re-import of the same input gives the same bytes.

## What the patches add

ST's open pin data knows which signals a pin can carry and with which AF number. It does not know
the electrical side of a pin or which signals a peripheral needs to work. pinmapr adds this from the
datasheet with **patches**: small YAML files in `data/<pack>/patches/`, applied in file name order on
every import.

| Patch | Adds | Without it |
| --- | --- | --- |
| `10-h743-io-structure.yaml` | The I/O structure of every pin from DS12110 Rev 11, Table 9 (`FT_u`, `TT_a`, …), with the PDF page. 5 V tolerance is derived from it: `FT*` is tolerant, `TT*` is not. | The hover shows no I/O structure. A signal marked `fiveVolt: true` gets the error *"has no curated 5 V tolerance data; check the datasheet"* instead of a real answer. |
| `20-peripheral-rules.yaml` | Which signals a peripheral type needs: an SPI needs SCK and MISO or MOSI, an I2C needs SCL and SDA, and so on for USART, UART, LPUART, FDCAN, SDMMC and QUADSPI. | `peripheral-incomplete` never reports anything. All other checks work. |

So **patches are optional**. Without them you still get pins, functions, AF numbers, conflicts,
reserved and system pins, the package view and code generation. With them you get the 5 V and
completeness checks and a richer hover.

The patch format can also **correct** ST's data (`signals:` with `op: add` or `op: remove`). The
STM32H743 currently needs no correction: the cross-check against Zephyr finds no difference.

Rules for every patch (enforced by the importer):

- `appliesTo` names the parts (`STM32H743*`) and `source` names the document and revision. Every
  entry carries the **page** where it can be checked.
- A correction that is no longer needed fails the import. For example, if ST adds a signal that a
  patch adds too, the patch is reported as obsolete. Fixes are revisited instead of piling up.
- Pins that do not exist in a package are skipped, so one patch serves all packages of a part.

Example entries:

```yaml
# 10-h743-io-structure.yaml
id: h743-io-structure
appliesTo: [STM32H743*]
source: { document: DS12110, revision: '11', section: Table 9. Pin/ball definition }
pins:
  PA9: { ioStructure: FT_u, page: 80 }
  PA4: { ioStructure: TT_a, page: 69 }
```

```yaml
# 20-peripheral-rules.yaml
id: stm32h7-peripheral-rules
appliesTo: [STM32H7*]
source: { document: DS12110, revision: '11', section: 3 Functional overview }
peripherals:
  SPI: { requires: [[SCK], [MISO, MOSI]], page: 49 }   # SCK, and MISO or MOSI
  I2C: { requires: [[SCL], [SDA]], page: 47 }
```

## How the data is checked

| Check | What it proves |
| --- | --- |
| `pnpm import:check` (also part of `pnpm test`) | The committed device files are exactly what the importer produces from the pinned submodule commit and the patches. Nobody edited them by hand. |
| `pnpm crosscheck:zephyr data/<pack>` | The AF numbers match Zephyr's `hal_stm32` pin data, which Zephyr generates from ST data with its own tooling. Writes `data/<pack>/crosscheck/zephyr.md`. Result for the STM32H743: 0 differences in 16 parts. Needs network access, so it is not part of `pnpm test`. |
| Unit test | 19 AF entries spot-checked against DS12110 Table 10. |
| `pinmapr pack verify` (in every project's CI) | The vendored copy in the project still matches its sha256. |

## How the data gets into a project

1. Each release contains one zip per data pack: `pinmapr-data-stm32h7-<version>.zip`.
2. **pinmapr: New Board** in VS Code (or `pinmapr pack add <part> --from <zip>`) copies the one device
   file into `.pinmapr/devices/<part>.json` and writes `device.pack` and `device.integrity` into the
   board file. The extension finds packs in a local folder or zip (`pinmapr.dataPath`) or in the
   release assets of a repository (`pinmapr.dataRepo`, GitHub or any git server such as Azure Repos).
3. Commit `.pinmapr/` with the board file. Every colleague and every CI run now uses the same data,
   without network access.
4. Newer data only arrives on purpose: **pinmapr: Upgrade Pack** shows the impact on each board
   before it writes anything (or run `pinmapr pack add` again).

If you suspect a wrong pin, hover over it to see what the data says, then open an issue with the
datasheet page. The fix becomes a patch.

## Adding an STM32 part or family

ST's repository covers nearly every STM32, and the importer reads any part from it, so this is
mostly configuration. Work in the dev container.

### 1. Choose the pack

- **Same family, more parts** (for example the STM32H753 or H750 next to the H743): add a pattern to
  `include:` in `data/stm32h7/import.yaml`.
- **A new family** (for example the STM32G4): create `data/stm32g4/import.yaml`. The importer picks
  up every `data/*/import.yaml`.

```yaml
# data/stm32g4/import.yaml
# Import configuration for the stm32g4 pack (read by packages/vendors/scripts/import-stm32.ts).
# Bump `version` (YYYY.MM.patch) whenever the generated data changes.
pack: stm32g4
version: 2027.01.0
source: sources/STM32_open_pin_data
include:
  - STM32G474*
```

Patterns are matched against part numbers (`STM32G474RETx`), with `*` as a wildcard. Keep the scope
small at first. Every imported part should be one somebody will actually review.

### 2. Import and look at the result

```sh
pnpm import:stm32 data/stm32g4
```

This writes `devices/*.json` and `pack.yaml`. Open a device file and compare a few pins with the
datasheet: package positions, AF numbers, analog functions.

### 3. Cross-check

```sh
pnpm crosscheck:zephyr data/stm32g4
```

Commit the report in `data/stm32g4/crosscheck/zephyr.md`. A difference is not automatically an
error on either side. Check it in the datasheet and fix it with a patch if needed.

### 4. Add patches (recommended)

- **I/O structure.** Copy the pin table of the datasheet (usually "Pin/ball definition") into
  `patches/10-<line>-io-structure.yaml`, one `PXn: { ioStructure: …, page: … }` per pin. This is the
  one real manual step. It enables the 5 V checks and the I/O structure in the hover.
- **Peripheral rules.** For a new family, copy `20-peripheral-rules.yaml` into the new pack, set
  `appliesTo` and point `source` and the pages at the family's datasheet. For more parts of the same
  family, the existing rules (`STM32H7*`) already apply.
- Use one patch file per source document. A patch for the H743 datasheet must not claim to cover
  the H753, even if the tables look the same.

Run `pnpm import:stm32` again after every patch change.

### 5. Test, version and release

- For a new pack, add it to the byte-identical import test in
  `packages/vendors/test/stm32.test.ts`, which checks `data/stm32h7` by name.
- Bump `version` in `import.yaml` whenever the generated data changes.
- `pnpm lint`, `pnpm test` and `pnpm build` must stay green. Commit with
  `feat(data): …`.
- The release picks up every pack in `data/` and publishes `pinmapr-data-<pack>-<version>.zip`. The
  New Board wizard lists the new family on its own. No code change is needed.

### Things to watch

- **STM32F1** maps alternate functions by remapping, not by AF numbers. The current mux model
  (`stm32-af`) assumes AF numbers, so the F1 needs its own model. Every other STM32 family uses AF
  numbers, but only the H743 has been imported so far.
- Pads such as `PC2_C` (analog switches on the H7) are handled by the `pin-conflict` rule. Other
  families may have their own special pins, so compare a few of them with the pin table.
- The built-in `cpp-header` template and its MCAL types fit any STM32 (`GPIOA`, AF numbers).

## Adding another vendor

Microchip SAM, Nordic, Raspberry Pi RP and others are on the roadmap (phase 4). They need more than
configuration:

1. **License first.** Only data that may be redistributed goes into a published pack, and the
   license notice travels with it (as ST's does in every `pack.yaml`). A source with an unclear
   license needs the owner's decision first. Until then, it can only run as a local import on
   the user's machine.
2. **An importer** in `packages/vendors/src/<vendor>/` that writes the same `pinmapr/device-1` files.
   The format is vendor-neutral apart from `mux.model`, so a vendor with a different pin mux adds a
   new mux model instead of changing the pin structure.
3. **Patches** for whatever the vendor data lacks, with the same rules (document, revision, page).
4. **A cross-check** against an independent second source, like Zephyr for STM32.
5. **Code generation:** the board file and the rules stay the same, but the built-in `cpp-header`
   template is shaped for STM32 and needs a variant for the vendor's MCAL.

The design decisions behind all this are in [ADR 0004](../decisions/0004-device-file-format.md)
(device file format) and [ADR 0005](../decisions/0005-stm32-import.md) (STM32 import scope).
