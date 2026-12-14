# Review guide

A walk through everything phases 1 and 2 built, in about 15 minutes. Status, known gaps and the
decision log: [progress.md](progress.md), [decisions/](decisions/).

## 1. Open the dev container (3 min, mostly waiting)

1. Clone the repository, open it in VS Code and run **Dev Containers: Reopen in Container**. The first
   build installs Node.js, pnpm, Python, g++, xvfb and the headless browser for the webview tests, and
   runs `pnpm install`.
2. In the container terminal, build everything once and run the checks every milestone ends with:

   ```sh
   pnpm build && pnpm lint && pnpm test
   ```

   Optional (slower): `pnpm test:vsix` packages the extension and runs the VS Code integration tests
   against the VSIX in a headless VS Code; `pnpm compile && pnpm test:exe` builds the standalone CLI
   executables and runs the CLI suite against the Linux one.

## 2. Board file and editor support (4 min)

Press **F5** (*Run pinmapr extension*). A second VS Code window (Extension Development Host) opens the
`examples/` folder. Open `sensorboard/sensorboard.pinmap.yaml`.

- **Hover** over `PA9`: pin position, status (used by `debug_uart.tx`), the functions it offers.
- **Completion**: in `rx: { pin: PA10, … }` replace `PA10` and press Ctrl+Space: pins come with their
  status (free, used by …, reserved). Do the same on `function:` to see the functions of the pin with
  their AF number.
- **Key completion**: Ctrl+Space where a key goes offers the keys that are still missing there, with
  their description (required ones first; `init` is required for a `GPIO_Output`). After
  `rx: { pin: PA10, function: USART1_RX, pull: up, ` it offers `speed`, `output`, …; picking `speed`
  inserts `speed: ` and lists the values right away. On a new line under `signals:` of `debug_uart`
  it offers the unassigned USART1 functions (`cts`, `rts`, …) as complete signals on a free pin, plus a
  *new signal* template; under `reserved:` the pins, under `ignore:` the rule ids.
- **Problems**: change `rx` to `pin: PA9`. Both signals get a pin-conflict error, in the editor and in
  the Problems view, while you type.
- **Quick fixes**: on the error, press Ctrl+. → *Move debug_uart.rx to PB7 (free)* (or another free pin
  with `USART1_RX`). Only that value changes; comments and layout stay as they were.
- Delete `init: low` from `led_status`: *missing init* error, quick fix *Add init: low/high*. Other
  rules offer *Ignore … (with reason)*, which writes an `ignore:` entry with a `TODO` reason.

## 3. Visual editor (4 min)

With the board file open, click the **pinmapr: Open Visual Editor** button in the editor title (or
*Open With… → pinmapr Board Editor*). The text editor stays the default; both views edit the same
document, so try split view: changes appear in the YAML immediately, and Ctrl+Z works in either.

![Signal table](images/editor-table.png)

- **Header**: board name with part and package, problem count, an *Unsaved* marker with **Save**
  while the file has unsaved edits, and buttons for the YAML text, **Preview code** (asks which
  generated file to preview when there are several, then opens its live preview next to the editor)
  and **Generate**. Below it, the *Signals*
  and *Package* tabs (arrow keys switch them).
- **Signal table**: each group is a card with its peripheral, signal count and note; hover the group
  header to add a signal, add or edit the note (click the note to edit it), rename or remove the group
  (two clicks). Groups collapse (chevron, or collapse/expand all in the toolbar); *Add group* creates an
  empty one. Filter at the top, click a column header to sort (sorting shows a flat list). The peripheral
  dropdown changes the instance (`SPI1` → `SPI2`) and re-routes the functions. Click a row to edit it in
  the inspector; arrow keys move the selection, Esc clears it.
- **Defaults** (toolbar): board-wide pull, speed and output for signals that do not set them.
- **Inspector** (right, with a signal selected): edit name, group (or a new one), pin, function, pull,
  speed, output, init and note. Dropdowns apply when you pick a value, text fields on Enter or when you
  leave them (Esc restores). It also lists the signal's problems with *Ignore with reason…*, and its
  ignored rules with a button to check them again.
- **Signal search** (right): type `usart2 tx` → candidate pins with status and AF. *Assign* proposes
  a group and name (`usart2.tx`) and writes the signal. If the function belongs to a peripheral that
  needs more signals (SPI2_SCK → MISO, MOSI), the form offers *Configure all of SPI2…*, keeping the
  chosen pin; after a single assign the same offer stays above the search. Select a row in the table
  first and the search shows where that signal can move instead (*Move here*).
- **Whole peripheral**: type `spi2` and pick *SPI2*: SCK, MISO and MOSI are preselected on free pins
  close together (highlighted in the package view); change a pin and the others adapt, tick NSS if
  needed, then *Assign 3 signals* creates the group and all signals in one undo step. I2C signals get
  `output: open-drain`. An empty board offers USART1, SPI1, I2C1, … as starters.

![Whole-peripheral assign](images/editor-peripheral.png)

![Signal search with a selected signal](images/editor-search.png)

- **Package view** (*Package* tab): the LQFP144 with each pin coloured (assigned, conflict, reserved,
  free, power). Click a pin to select its signal; drag an assigned pin: valid targets light up (green
  free, yellow used), dropping moves the signal. With a signal selected, its possible pins are shown
  in green without dragging. **Ctrl+mouse wheel** (or pinch) zooms at the cursor, the wheel or a drag on
  the background pans, the toolbar and `+`/`-`/`0` zoom and fit; the zoom survives switching tabs.
  Click a free pin to see what it can do: pick a function to assign it there, or reserve the pin
  with a reason. *Find* (`usart1 tx`, `PA9`, `imu_spi`) dims every other pin; Enter selects a single
  match. Arrow keys walk the pins, Enter selects, Esc clears; the line below the drawing describes the
  hovered pin. A BGA device is drawn as a ball grid.

![Package view](images/editor-package.png)

![What can this pin do?](images/editor-package-pin.png)

![Package view, zoomed in](images/editor-package-zoom.png)

The editor follows the VS Code theme:

![Light theme](images/editor-light.png)

## 4. Code preview and generation (2 min)

- In the Explorer, the **pinmapr Generated Files** view lists the outputs of
  `sensorboard/pinmapr.codegen.yaml` (`pins.hpp`, `pins.h`, `pinout.md`), each marked *up to date* or
  *out of date*. They are rendered live from the open, unsaved board file.
- Change a pin in the board file: the entries turn *out of date*. Click one for the preview,
  *Compare with Committed File* for the diff.
- **pinmapr: Generate** writes the files. External generators (`pinmapr.codegen.external.yaml`, Python
  and CMake in `examples/generators/`) only run in a trusted workspace.
- **pinmapr: New Board** (family → device → name) and **pinmapr: Upgrade Pack** work against the local
  data in `data/` here (`examples/.vscode/settings.json`); `pinmapr.dataRepo` points them at the
  release assets or tags of a repository instead.
  New Board opens the visual editor and, in a project without one, writes a default
  `pinmapr.codegen.yaml`; without any reachable device data the error offers *Choose Data Pack…*.
  *Help → Welcome → Walkthroughs → Get started with pinmapr* is the guided tour for newcomers.

## 5. CLI basics (2 min)

In the container terminal (`pnpm build` writes `packages/cli/dist/pinmapr.cjs`; the standalone
executables behave the same):

```sh
alias pinmapr="node $PWD/packages/cli/dist/pinmapr.cjs"
cd examples/sensorboard
pinmapr validate                       # every *.pinmap.yaml below here; also --format json|junit|sarif
pinmapr pack verify                    # vendored device file matches its sha256
pinmapr generate --check               # generated files are up to date (what CI runs)
pinmapr report sensorboard.pinmap.yaml --format md
pinmapr compare-header ../../test/fixtures/compare/old-pins.hpp generated/pins.hpp
pinmapr --help
```

Migrating from the Excel pin list (CSV import with a mapping profile): [examples/migration](../examples/migration).
Using pinmapr in a firmware repository's CI: [examples/ci](../examples/ci).

## 6. Decisions for the owner

These were left open on purpose (see CLAUDE.md):

- **Publishing a release.** The release workflow only creates a *draft* GitHub release for a `v*` tag
  (CLI executables, `pinmapr.cjs`, data pack zips, the VSIX, `SHA256SUMS`). Nothing has been pushed.
- **Making the repository public** and the employment-contract check before it.
- **MCAL template signature.** The C++ header uses the assumed signature from CLAUDE.md (built-in
  template and stub header only); confirm or correct it.
- **Phase 1 gate with the real old header.** `compare-header` is verified against a synthetic old
  header; run it against the real one once available.
