# pinmapr for VS Code

Pin planning for microcontroller boards in `*.pinmap.yaml` board files.

- **Problems as you type**: pin conflicts, functions not available on a pin, missing `init` for outputs,
  peripherals split across instances, 5 V tolerance, naming, `TODO`s.
- **Completion and hover**: pins with their status (free, used by …, reserved) and the functions they
  offer, functions of the current pin with their AF number, pin details on hover. Ctrl+Space where a
  key goes offers the missing keys of that mapping (with their description), the unassigned signals of
  a group's peripheral on free pins, pins under `reserved:` and rule ids under `ignore:`.
- **Quick fixes**: move a signal to a free pin that offers its function, add `init: low|high`, ignore
  a rule for one signal with a reason.
- **Visual editor** (*Open With… → pinmapr Board Editor*, or the button in the editor title): signal
  table (click a row, edit it in the inspector), signal search ("where can USART2_TX go?"), zoomable package view (Ctrl+wheel) with
  drag and drop. The YAML file stays the only model: every change is a minimal text edit, so undo, save,
  split view and git work as usual. The text editor stays the default.
- **Code preview**: the *pinmapr Generated Files* view renders the generators from
  `pinmapr.codegen.yaml` live and diffs them against the committed files. **pinmapr: Generate** writes
  them.
- **Data packs**: **pinmapr: New Board** (vendor family → device → name) and **pinmapr: Upgrade Pack**
  (shows the impact on each board before writing), from a local folder or zip (`pinmapr.dataPath`) or
  from the release assets or tags of a repository (`pinmapr.dataRepo`, GitHub or Azure Repos).

Board files and generated code belong to you. pinmapr is MIT licensed.
