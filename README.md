# pinmapr

Vendor-neutral pin planning for microcontroller boards: a board file in git, validated MCU data,
user-customizable code generation and (later) a cross-check against the schematic.

> Status: in development. See [docs/progress.md](docs/progress.md).

pinmapr is **not** a CubeMX clone. It does not configure clocks, peripheral parameters, middleware,
DMA or interrupts, and it does not generate projects. It manages one thing well: which signal goes to
which pin, with which electrical settings, and the code and documentation derived from that.

## Quick start

pinmapr is a single executable. No Node.js, Python or other runtime is needed.

1. Download from the release: the executable for your machine (`pinmapr-windows-x64.exe`,
   `pinmapr-linux-x64` or `pinmapr-linux-arm64`), the data pack (`pinmapr-data-stm32h7-<version>.zip`)
   and `SHA256SUMS`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing` (Linux) or
   `Get-FileHash` (PowerShell). Put the executable on your `PATH` as `pinmapr` (`pinmapr.exe`).
2. In your firmware repository, vendor the device file. Builds and CI then need no network and no
   data pack:

   ```sh
   pinmapr pack add STM32H743ZITx --from pinmapr-data-stm32h7-2026.12.0.zip
   ```

3. Write a board file, e.g. `board.pinmap.yaml` (see [docs/board-file.md](docs/board-file.md) and
   [examples/sensorboard](examples/sensorboard)), and check it:

   ```sh
   pinmapr validate
   ```

   Coming from an Excel pin list? See [examples/migration](examples/migration).

4. Generate code and documentation, configured in `pinmapr.codegen.yaml`
   ([docs/codegen.md](docs/codegen.md)), and commit the output:

   ```sh
   pinmapr generate
   pinmapr report board.pinmap.yaml --format html -o pins.html
   ```

5. In CI, fail when anything is out of date. Either download a pinned release asset in the job or
   vendor the executable under `tools/pinmapr/` in the firmware repository. Complete examples:
   [GitHub Actions](examples/ci/github-actions.yml), [Azure Pipelines](examples/ci/azure-pipelines.yml).

   ```sh
   pinmapr validate --format junit > pinmapr.xml
   pinmapr pack verify
   pinmapr generate --check
   pinmapr fmt --check      # optional: keys in canonical order (`pinmapr fmt` fixes it)
   ```

`pinmapr --help` and `pinmapr <command> --help` list all options. Exit codes: 0 ok, 1 findings or
check failed, 2 usage error, 3 internal error.

`pinmapr.cjs` in the release is the same CLI as one JavaScript file for machines that have Node.js 22:
`node pinmapr.cjs validate`.

## VS Code extension

`pinmapr-vscode-<version>.vsix` from the release: in VS Code run **Extensions: Install from VSIX…**.
It brings its own copy of pinmapr; no CLI or Node.js is needed.

- Problems, completion, hover and quick fixes in `*.pinmap.yaml` while you type.
- A visual editor (*Open With… → pinmapr Board Editor*): signal table with group cards, signal search
  ("where can USART2_TX go?"), **whole-peripheral assign** ("SPI2" → SCK/MISO/MOSI on free pins next
  to each other), an inspector that edits every property of the selected signal, and a zoomable package view with drag and
  drop, find and "what can this pin do?". Every change is a minimal edit of the YAML text, so
  comments, undo and git diffs stay clean. The text editor stays the default.
- Live preview of the generated files with a diff against the committed ones; **pinmapr: Generate**.
- **pinmapr: New Board** and **pinmapr: Upgrade Pack** from local data packs or the release assets of a
  repository (`pinmapr.dataPath`, `pinmapr.dataRepo`).

![Signal table and search](docs/images/editor-search.png)

![Whole-peripheral assign in the package view](docs/images/editor-peripheral.png)

## Ownership of your files

pinmapr is MIT licensed (see [LICENSE](LICENSE)). Board files you write and code pinmapr generates
for you belong to you; pinmapr places no license terms on them.

## Development

All development happens in the dev container. See [CONTRIBUTING.md](CONTRIBUTING.md); a guided tour
of the features is in [docs/review-guide.md](docs/review-guide.md).
