# Migrating from the Excel pin list

1. Export the pin list sheet as CSV (any delimiter, UTF-8 or Windows-1252).
2. Let PinmapR guess a mapping profile and review it:

   ```sh
   pinmapr import csv pins.csv --init-profile pins.profile.yaml
   ```

3. Vendor the device and import:

   ```sh
   pinmapr pack add STM32H743ZITx --from <data packs>
   pinmapr import csv pins.csv --profile pins.profile.yaml --device STM32H743ZITx --from <data packs>
   ```

   This writes `pins.pinmap.yaml` and `pins.import-report.md`. Every CSV row appears in the report:
   imported, imported with `TODO` (unknown pin or function), skipped (no signal) or filtered by the
   profile. Nothing is dropped silently.
4. Resolve the `TODO`s (`pinmapr validate` lists them), generate the header and compare it with the
   old one:

   ```sh
   pinmapr generate
   pinmapr compare-header old/pins.hpp generated/pins.hpp
   ```

   Reviewed, intended differences go into a file passed with `--accept`:

   ```yaml
   accepted:
     PD14: chip select now starts high (was a bug in the old sheet)
   ```

`excel-export.profile.yaml` is the profile for the synthetic sample in
`test/fixtures/csv/sensorboard-old.cp1252.csv` (semicolons, Windows-1252, title rows above the
header, `PA.9` pin names, `0/1` init values).
