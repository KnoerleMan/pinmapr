# 0009 – CSV import and header comparison

## Context

The real Excel export and the old header are not available (CLAUDE.md, open points). M6 is built
against a synthetic sample with typical quirks.

## Decision

- **Sample**: `test/fixtures/csv/sensorboard-old.cp1252.csv` — semicolons, Windows-1252 (`µ`, `Ø`, `²`,
  `°`), two title rows and an empty row above the header, `PA.9` pin names, `0/1` init values,
  quoted cells with delimiters, CRLF, a power pin row, an unknown function and an unknown pin.
- **Profile** (`pinmapr/csv-profile-1`, contract in `contracts/`): delimiter, encoding (`utf-8`,
  `windows-1252`), 1-based header row, column per board field (header text or letter), regex
  transforms, exact value maps, include/exclude filters and defaults — all keyed by board field and
  applied in that order (filters see transformed values).
- **Windows-1252** is decoded by our own table so Node, Bun and browsers agree.
- **Nothing dropped silently**: every row after the header gets an outcome in
  `<board>.import-report.md` (`imported`, `todo`, `skipped` for rows without a signal such as supply
  pins, `filtered`); only completely empty rows are just counted. Unknown pins/functions become `TODO`
  and keep the original cell text in `note`. Invalid electrical values are left out and reported.
- **Group/signal names** are derived from the cells (`Debug UART` → `debug_uart`, Unicode folded:
  `I²C` → `i2c`); duplicates get a `_2` suffix (reported). `peripheral:` is set when all
  peripheral signals of a group share one instance (analog/system instances excluded).
- **`import` needs the vendored device** (`pack add` first) and the pack version, either `--pack` or
  found by sha256 in `--from`/`$PINMAPR_DATA`.
- **`compare-header`** parses `using <Pin> = …::<Kind><args>;` declarations (multi-line allowed),
  normalizes whitespace, namespace qualifiers of enum values and integer suffixes (`9U`), and compares
  per pin: added, removed, kind changed, argument changed (named by position). Logical aliases are
  not compared. `--accept <yaml>` marks reviewed differences; exit 0 when only accepted ones remain.

## Consequences

When the real export arrives, only a new profile (and possibly more value maps) should be needed.
If the old header uses another declaration style, `parseHeaderPins` needs an adapter.
