# 0018 – `pinmapr fmt`: canonical key order, fixed as text

## Context

CLAUDE.md names an optional ordering check, `pinmapr fmt --check`, next to the rule that edits never
reorder keys or reformat. The backlog does not specify it.

## Decision

- Only the fixed keys of the format have a canonical order:
  top level `schema, board, device, defaults, reserved, groups`; `board`: `name, revision, designator,
  description`; `device`: `part, pack, integrity`; `defaults`: `pull, speed, output`; a group:
  `peripheral, note, signals`; a signal: `pin, function, init, pull, speed, output, fiveVolt, note,
  ignore` (`init` right after `function`, as in the example board: "GPIO_Output, starting high").
  Unknown keys go last in their original order.
- The order of groups, signals, reserved pins and ignore entries is the user's and never changes.
- `pinmapr fmt --check` lists every mapping out of order (file, line, expected order) and exits 1;
  `pinmapr fmt` rewrites the files. Both default to every board below the current directory.
- Fixing moves whole entries as text (with the comment lines directly above them; comments above the
  first entry of a mapping stay as its header). Blank lines stay where they were. Flow mappings are
  rebuilt with `, ` separators; a flow mapping with comments or line breaks is refused. CRLF files
  stay CRLF. Everything else in the file keeps its bytes: no YAML re-serialization.
- The logic lives in `core` (`checkOrder`, `formatOrder`), so the extension can offer it later.

## Consequences

- Edits from the visual editor append new keys at the end of a signal, so a board edited there may
  need `pinmapr fmt` before `--check` passes. That is why the check is optional and not part of
  `validate`.
