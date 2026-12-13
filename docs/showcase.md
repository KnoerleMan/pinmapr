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

## 3. The visual editor (5 min)

Editor title button **pinmapr: Open Visual Editor** (split it next to the YAML to show both stay in sync).

- Signal table: filter, sort, double-click a cell to edit; the peripheral dropdown moves a group from
  `SPI1` to `SPI2` and re-routes its pins.
- Signal search: `usart2 tx` → free pins with AF → *Assign* writes a new signal with a proposed name.
- Package tab: the LQFP144 coloured by status. Ctrl+mouse wheel zooms at the cursor, drag the
  background to pan. Select `debug_uart.tx` in the table: its possible pins light up green; drag it
  to one. Click a free pin: *what can this pin do?*, assign a function there or reserve the pin.
- Ctrl+Z undoes in either view; the YAML diff stays minimal.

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
..\pinmapr.exe report sensorboard.pinmap.yaml --format html -o pins.html
```

The same commands run in GitHub Actions and Azure Pipelines with no network and no runtime
(`examples/ci/`).

## What is next

Altium netlist import and schematic cross-check, semantic diff between board revisions, more vendors.
