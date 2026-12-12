# PinmapR

Vendor-neutral pin planning for microcontroller boards: a board file in git, validated MCU data,
user-customizable code generation and (later) a cross-check against the schematic.

> Status: in development. See [docs/progress.md](docs/progress.md).

PinmapR is **not** a CubeMX clone. It does not configure clocks, peripheral parameters, middleware,
DMA or interrupts, and it does not generate projects. It manages one thing well: which signal goes to
which pin, with which electrical settings, and the code and documentation derived from that.

## Ownership of your files

PinmapR is MIT licensed (see [LICENSE](LICENSE)). Board files you write and code PinmapR generates
for you belong to you; PinmapR places no license terms on them.

## Development

All development happens in the dev container. See [CONTRIBUTING.md](CONTRIBUTING.md).
