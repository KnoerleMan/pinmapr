# Showcase (about 15 minutes)

A demo script for a machine without Node.js or Python: only VS Code and the release assets.
For a full review in the dev container see [review-guide.md](review-guide.md).

## Before the session

1. From the GitHub release download `pinmapr-vscode-<version>.vsix`, `pinmapr-windows-x64.exe`,
   `pinmapr-data-stm32h7-<version>.zip`, `SHA256SUMS` and *Source code (zip)* (for `examples/`).
   Check them: `Get-FileHash .\pinmapr-windows-x64.exe` and compare with `SHA256SUMS`.
2. Unpack the source zip and copy `examples/sensorboard` to a scratch folder, e.g. `C:\demo\sensorboard`.
   Run `git init` there if git is available, so the diffs later show what changed.
3. Install the extension: *Extensions: Install from VSIX…*. If corporate policy blocks VSIX files or
   unsigned executables (SmartScreen), clear that before the session.
4. Rename the executable to `pinmapr.exe` and put it next to the demo folder (or on `PATH`).
5. Open `C:\demo\sensorboard` in VS Code and trust the workspace.
6. Optional: *Help → Welcome → Walkthroughs → Get started with pinmapr* gives newcomers a guided tour
   (create a board, visual editor, whole peripheral, problems, generate).

## 1. The problem (1 min)

Pin lists in Excel, headers by hand or by macro, no check against the MCU's real mux options, and
every change is a merge conflict. pinmapr keeps one board file in git, validates it against the
vendor's pin data, and generates the code from it.

## 2. The board file (3 min)

Open `sensorboard.pinmap.yaml`: readable YAML, one line per signal, comments survive every edit.

- Hover `PA9`: position, status, functions with their AF numbers.
- Change `rx: { pin: PA10` to `PA9`: a pin conflict appears while typing. Ctrl+. → *Move debug_uart.rx
  to … (free)*. Only that value changes.
- Delete `init: low` from `led_status`: outputs must declare their reset level; the quick fix adds it.
- Delete `output: open-drain` from `sensor_i2c.scl`: I2C needs open-drain; the quick fix puts it back.

## 3. The visual editor (5 min)

Editor title button **pinmapr: Open Visual Editor** (split it next to the YAML to show both stay in sync).

- Signal table: groups as cards; filter, sort; click a row and edit it in the inspector on the right
  (pin, function, pull, speed, output, init, note, name, group);
  the peripheral dropdown moves a group from `SPI1` to `SPI2` and re-routes its functions.
- **Whole peripheral** (the highlight): type `spi2` in the search, pick *SPI2*. SCK/MISO/MOSI land on
  free pins next to each other, shown in purple in the package; change one pin, the rest adapt;
  *Assign 3 signals* writes the group in one step.
- Select a signal: the inspector shows its problems with *Ignore with reason…*.
- Package tab: the LQFP144 coloured by status. Ctrl+mouse wheel zooms at the cursor, drag the
  background to pan. Select `debug_uart.tx` in the table: its possible pins light up green; drag it
  to one. Click a free pin: *what can this pin do?*, assign a function there or reserve the pin.
  *Find* `usart1 tx` shows every pin that can carry it.
- **Generate** in the editor header writes the files.
- Ctrl+Z undoes in either view; the YAML diff stays minimal.
- If a visual editor ever stays empty, close all editors and open it again (a VS Code webview race,
  see known gaps in `docs/progress.md`).

Optional, from scratch: **pinmapr: New Board** in an empty folder (with a `.git` or `.pinmapr`
folder) → STM32H743ZITx → `demo`. It opens the visual editor with starter peripherals and writes a
`pinmapr.codegen.yaml`, so **Generate** works at once. If the corporate network blocks GitHub, the
error offers *Choose Data Pack…*: pick the downloaded `pinmapr-data-stm32h7-*.zip`.

## 4. Generated code (3 min)

- Explorer → **pinmapr Generated Files**: `pins.hpp`, `pins.h`, `pinout.md`, rendered live from the
  unsaved board. Move a pin: the entries turn *out of date*; click one for the diff against the
  committed file.
- The ▶▶ button (*Generate Files*) writes them. Headers carry only an input hash: no dates, no tool
  versions, so regenerating never creates noise in git.
- Templates are user-editable (LiquidJS) or an external command; the MCAL header is the built-in one.

## 5. CI (2 min)

In a terminal in the demo folder:

```powershell
..\pinmapr.exe validate
..\pinmapr.exe pack verify
..\pinmapr.exe generate --check   # fails when someone forgot to regenerate
..\pinmapr.exe fmt --check        # optional: canonical key order
..\pinmapr.exe report sensorboard.pinmap.yaml --format html -o pins.html
```

The same commands run in GitHub Actions and Azure Pipelines with no network and no runtime
(`examples/ci/`).

## What is next

Altium netlist import and schematic cross-check, semantic diff between board revisions, more vendors.
