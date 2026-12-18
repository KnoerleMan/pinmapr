# The VS Code extension

The extension is the main tool for planning pins. It works on the board file (`*.pinmap.yaml`)
in two views that stay in sync:

- the **text editor**, which shows problems, completion, hover and quick fixes while you type, and
- the **visual editor**, which has a signal table, a pin search and a drawing of the package.

Both views edit the same file. Undo, save, split view, comments and git diffs keep working.

![The visual editor: signal table, inspector and signal search](../images/editor-search.png)

- [Install](#install)
- [Create a board](#create-a-board)
- [The text editor](#the-text-editor)
- [The visual editor](#the-visual-editor)
- [Generated files and code preview](#generated-files-and-code-preview)
- [Data packs and upgrades](#data-packs-and-upgrades)
- [Settings](#settings)
- [Keyboard and mouse](#keyboard-and-mouse)
- [Troubleshooting](#troubleshooting)

## Install

1. From the GitHub release, download `pinmapr-vscode-<version>.vsix`.
2. In VS Code, run **Extensions: Install from VSIX…** and pick the file.

The extension comes with its own copy of pinmapr. You do not need the CLI, Node.js or Python.

For a guided tour, open **Help → Welcome → Walkthroughs → Get started with pinmapr**. It covers
creating a board, the visual editor, assigning a whole peripheral, problems and generating code.

## Create a board

Run **pinmapr: New Board** from the command palette (Ctrl+Shift+P):

1. Pick the vendor family, for example `stm32h7`.
2. Pick the device and package, for example `STM32H743ZITx` (LQFP144).
3. Enter a board name.

pinmapr then:

- copies the device file into `.pinmapr/devices/` with a sha256 checksum, so the project works
  offline and every machine checks against the same data,
- writes `<name>.pinmap.yaml` with a few example peripherals,
- writes a default `pinmapr.codegen.yaml`, so **Generate** works right away,
- opens the visual editor.

The device data comes from local packs (`pinmapr.dataPath`) or from the release assets of a
repository (`pinmapr.dataRepo`, the public pinmapr repository by default). If the network blocks
GitHub, the error message offers **Choose Data Pack…**: select the downloaded
`pinmapr-data-stm32h7-<version>.zip`.

## The text editor

The YAML text editor stays the default for `*.pinmap.yaml`. pinmapr adds features to it; you can
keep typing YAML the way you are used to.

### Hover: what can this pin do?

Hover over a pin to see its package position, I/O structure, 5 V tolerance, current status and
every function it offers, each with its alternate-function (AF) number. Hover over a function to
see which other pins offer it and which of them are free.

![Hover over PA9: position, 5 V tolerance, status and all functions with AF numbers](../images/yaml-hover.svg)

### Problems while you type

The extension checks the file on every change and compares it with the vendor data. Problems
appear as squiggles in the text, in the **Problems** panel and in the visual editor. The checks are
the same ones that run in CI (see [rules.md](rules.md)).

Press **Ctrl+.** on a problem to see the quick fixes. For a pin conflict, pinmapr offers to move
the signal to a free pin that has the same function. Only that one value in the file changes.

![A pin conflict with the quick fix menu and the Problems panel](../images/yaml-quickfix.svg)

Every output must declare its reset level. There is no default, because a wrong default level can
switch on a load during reset. The quick fix adds `init: low` or `init: high`:

![An output without init and the quick fix that adds it](../images/yaml-init.svg)

Available quick fixes:

| Problem | Quick fix |
| --- | --- |
| `pin-conflict`, `pin-unknown`, `signal-unavailable`, `reserved-used`, `system-pin`, `not-5v-tolerant` | Move the signal to a free pin that offers its function (up to five suggestions) |
| `output-init-missing` | Add `init: low` or `init: high` |
| `i2c-push-pull` | Set `output: open-drain` |
| any rule reported on a signal (not `output-init-missing`) | Ignore the rule for this signal **with a reason**. The fix writes a placeholder (`TODO: explain why this is intended`); replace it with the real reason, which stays in the file for the review |

### Completion

- After `pin:`: all pins of the device with their status (free, used by …, reserved).
- After `function:`: the functions of the current pin with their AF number.
- **Ctrl+Space** where a key goes: the keys that are still missing in that mapping, each with its
  description. If the key has a fixed set of values (for example `pull`, `speed`, `output`, `init`),
  the list of values opens right away.
- Inside a group with a `peripheral:`: the signals of that peripheral that are not assigned yet,
  as complete entries on free pins.
- Under `reserved:`: pins. Under `ignore:`: rule ids.

## The visual editor

Open it with the **pinmapr: Open Visual Editor** button in the editor title bar, or with
*Open With… → pinmapr Board Editor*. You can split it next to the YAML text: changes in one view
appear in the other right away.

Every action in the visual editor is a small text edit in the YAML file. Comments, blank lines and
key order stay as they are, so the git diff shows only what you changed. **Ctrl+Z** undoes in both
views, and **Ctrl+S** saves.

### Header

The header shows the board name, part and package, and the problem count (for example
*no problems*). It also has **Preview code** (opens a preview of the generated file next to the
editor) and **Generate** (writes the generated files). An *Unsaved* marker with a **Save** button
appears when the file has unsaved changes.

### Signal table

![The signal table with group cards](../images/editor-table.png)

- Signals are grouped into cards, one per group (`debug_uart`, `sensor_i2c`, …). Each card shows its
  peripheral. Change the peripheral in the dropdown (for example `SPI1` → `SPI2`) and the functions
  of all signals in the group are routed again.
- Filter by group, name, pin or function. Sort by clicking a column header.
- Columns: pin, function, AF number, pull, speed, output type, init level and note. Values that come
  from the board `defaults` are shown dimmed.
- **Defaults** in the toolbar edits the board-wide pull, speed and output type.
- **Add group** creates a new group. In a group card you can rename the group, edit its note, add a
  signal, remove it or collapse it.
- Select a row with the mouse or with the arrow keys. Problems show as a colored stripe on the row.

### Inspector

Click a signal to edit it in the inspector on the right: name, group, pin, function, pull, speed,
output, init and note. Dropdowns offer only valid values. For example, the pin list shows only pins
that offer the selected function, with their AF number and status. Text fields apply when you
press Enter or leave the field.

The inspector also lists the problems of the signal. **Ignore with reason…** suppresses a rule for
this one signal and writes the reason into the file.

### Signal search: where can it go?

Type a function (`USART2_TX`) or a peripheral (`SPI2`) in the signal search on the right.

- For a function, the search lists every pin that offers it, with its package position, AF number
  and status. Each pin has an **Assign** button (highlighted on free pins).
- With a signal selected, the search shows where else that signal can go, with a **Move here**
  button on each free pin (see the screenshot at the top of this page).

### Assign a whole peripheral

Type a peripheral such as `spi2` in the search and pick **SPI2** under *Whole peripheral*. pinmapr
proposes free pins for all its signals, close to each other on the package. The proposed pins are
purple in the package view. If you change one pin, the others adapt. **Assign 3 signals** writes the
whole group in one step.

![Assigning the whole SPI2: proposed pins in purple](../images/editor-peripheral.png)

If you assign a single function of a peripheral (for example `SPI2_SCK`), the editor offers
*Configure all of SPI2…* and keeps the pin you chose.

### Package view

The **Package** tab draws the real package from the device data: quad packages (LQFP) and ball grid
arrays (BGA). Pins are colored by state: assigned, conflict, reserved, free, power and possible for
the selected signal. Every state also has a label in the legend.

![The LQFP144 package view with the inspector](../images/editor-package.png)

- Select a signal in the table. Its possible pins light up green. Drag the signal to one of them to
  move it.
- Click a free pin to see **what this pin can do**. Pick a function to assign it there, or reserve
  the pin with a reason (for example a test point).
- **Find** (`usart1 tx`, `PA9`, a signal name) highlights every matching pin.
- Hover a pin for details. Signal notes appear in the tooltip.

![What can PA0 do? All functions of a free pin, with reserve](../images/editor-package-pin.png)

Zoom and pan for large packages:

![Zoomed package view](../images/editor-package-zoom.png)

The visual editor follows the VS Code color theme:

![The visual editor in a light theme](../images/editor-light-package.png)

## Generated files and code preview

The **pinmapr Generated Files** view in the Explorer lists the generators from
`pinmapr.codegen.yaml` (by default `pins.hpp`, `pins.h` and `pinout.md`). Each file has a status:

| Status | Meaning |
| --- | --- |
| up to date | The committed file matches the current board file |
| out of date | The board changed; click to see a diff against the committed file |
| missing | The file has not been generated yet |
| not run | An external generator; run it on demand (trusted workspaces only) |

The preview uses the **unsaved** board file, so you can see the effect of a change on the header
before you save. **Generate Files** (▶▶) writes all files. The headers contain only a hash of the
inputs, with no date or tool version, so generating again never creates noise in git.

What the generated code looks like, and how to adapt the templates: [ci.md](ci.md) and
[../codegen.md](../codegen.md).

## Data packs and upgrades

- **pinmapr: New Board** takes devices from `pinmapr.dataPath` (a pack folder or zip) or from
  `pinmapr.dataRepo` (GitHub release assets; for private repositories, your VS Code GitHub sign-in is
  used; for Azure Repos, a git sparse checkout of the newest tag with your git credentials).
- **pinmapr: Upgrade Pack** loads a newer data pack. Before it writes anything, it shows a report of
  the impact on each board in the project.

## Settings

| Setting | Default | Purpose |
| --- | --- | --- |
| `pinmapr.dataPath` | empty | Local data packs: a pack folder, a pack zip or a folder containing either |
| `pinmapr.dataRepo` | `KnoerleMan/pinmapr` | Repository with data packs (`owner/repo`, GitHub URL or any git URL such as Azure Repos). Empty: offline, local packs only |
| `pinmapr.codegenConfig` | `pinmapr.codegen.yaml` | Code generation configuration, relative to the project root |
| `pinmapr.githubApiUrl` | `https://api.github.com` | GitHub API base URL (GitHub Enterprise Server) |

## Keyboard and mouse

| Where | Input | Action |
| --- | --- | --- |
| Text editor | Ctrl+. | Quick fixes for the problem under the cursor |
| Text editor | Ctrl+Space | Completion of pins, functions, keys and values |
| Both | Ctrl+Z / Ctrl+S | Undo / save (shared by both views) |
| Signal table | Arrow keys | Select the previous or next signal |
| Package view | Ctrl+wheel, pinch | Zoom at the cursor |
| Package view | Wheel, drag the background | Pan |
| Package view | `+` / `-` / `0` | Zoom in, zoom out, fit |
| Package view | Arrow keys, Enter, Esc | Walk the pins, select, clear |
| Package view | Drag a signal | Move it to another pin |

## Troubleshooting

- **The visual editor stays empty.** This is a VS Code webview issue that can happen when visual
  editors open and close quickly. Close all editors and open the board again.
- **New Board cannot reach GitHub.** Use **Choose Data Pack…** in the error message, or set
  `pinmapr.dataPath` to the downloaded data pack zip.
- **Your company blocks VSIX files.** Ask IT to allow the VSIX from the release. Its sha256 is in
  `SHA256SUMS`.
- **A problem looks wrong.** Hover over the pin to see what the device data says. Device data fixes
  go through reviewed patches with a datasheet reference, see [rules.md](rules.md#where-the-data-comes-from).
