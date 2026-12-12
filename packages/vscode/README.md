# PinmapR for VS Code

Pin planning for microcontroller boards in `*.pinmap.yaml` board files.

- **Problems as you type**: pin conflicts, functions not available on a pin, missing `init` for outputs,
  peripherals split across instances, 5 V tolerance, naming, `TODO`s.
- **Completion and hover**: pins with their status (free, used by …, reserved) and the functions they
  offer, functions of the current pin with their AF number, pin details on hover.
- **Quick fixes**: move a signal to a free pin that offers its function, add `init: low|high`, ignore
  a rule for one signal with a reason.
- **Visual editor** (*Open With… → PinmapR Board Editor*, or the button in the editor title): signal
  table with inline editing, signal search ("where can USART2_TX go?"), package view with drag and
  drop. The YAML file stays the only model: every change is a minimal text edit, so undo, save,
  split view and git work as usual. The text editor stays the default.
- **Code preview**: the *PinmapR Generated Files* view renders the generators from
  `pinmapr.codegen.yaml` live and diffs them against the committed files. **PinmapR: Generate** writes
  them.
- **Data packs**: **PinmapR: New Board** (vendor family → device → name) and **PinmapR: Upgrade Pack**
  (shows the impact on each board before writing), from a local folder or zip (`pinmapr.dataPath`) or
  from the release assets or tags of a repository (`pinmapr.dataRepo`, GitHub or Azure Repos).

Board files and generated code belong to you. PinmapR is MIT licensed.
