# Contributing

## Development environment

All development happens in the dev container (`.devcontainer/`). The host only needs Docker and
VS Code with the Dev Containers extension.

1. Clone the repository and open it in VS Code.
2. Run **Dev Containers: Reopen in Container**. The container installs Node.js 22, pnpm (pinned via
   Corepack in `package.json` → `packageManager`), Python 3.12, g++, xvfb, GitHub CLI and Claude Code,
   initializes the git submodules and runs `pnpm install`.
3. Everything else runs inside the container.

Behind a TLS-inspecting proxy (corporate networks), the container build fails to download tools
(for example the GitHub CLI feature with "certificate ... doesn't have a known issuer"). Put the
proxy's root CA certificates into `.devcontainer/certs/` as described in
[.devcontainer/certs/README.md](.devcontainer/certs/README.md) and rebuild. `node_modules` lives on a
Docker volume, so installs do not touch the (slow, virus-scanned) Windows bind mount.

Do not install tools on the host or into the global npm prefix. New tools go into the Dockerfile,
a dev container feature or `devDependencies`.

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm lint` | ESLint and Prettier check |
| `pnpm format` | Format with Prettier |
| `pnpm test` | Unit and golden tests (Vitest) |
| `pnpm build` | Type-check, bundle all deliverables, verify `contracts/` is up to date |
| `pnpm contracts:generate` | Regenerate the JSON Schemas in `contracts/` from `packages/model` |
| `pnpm test:integration` | VS Code extension integration tests in a headless VS Code (xvfb) |
| `pnpm test:vsix` | Package the VSIX and run the integration tests against it |
| `pnpm package:vsix` | Only package `packages/vscode/dist/pinmapr-vscode-<version>.vsix` |
| `pnpm compile` | Standalone CLI executables (`bun build --compile`) |
| `pnpm test:exe` | CLI suite against an executable (`PINMAPR_BIN`) |
| `pnpm screenshots` | Re-take the editor screenshots in `docs/images/` |
| `pnpm release:assets` | Collect release assets and `SHA256SUMS` in `dist/release/` |
| `pnpm import:stm32` | Re-import the device data in `data/` from `sources/STM32_open_pin_data` |
| `pnpm import:check` | Check that `data/` matches a fresh import (also part of `pnpm test`) |
| `pnpm crosscheck:zephyr data/<pack>` | Compare a pack's AF numbers with Zephyr's `hal_stm32` (needs network) |

Adding parts, a new STM32 family or another vendor is described in
[docs/guide/device-data.md](docs/guide/device-data.md).

The webview browser tests (part of `pnpm test`) run against the built webview, so run `pnpm build`
first. F5 starts the extension in an Extension Development Host on `examples/`.

Inside the dev container, the `code` command (including the one in `.vscode-test/`) talks to your own
VS Code window: `code --install-extension` installs into your session, not into a test instance.

Every change must keep `pnpm lint`, `pnpm test` and `pnpm build` green.

## Conventions

- Everything is English: code, comments, docs, commit messages.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/).
- `packages/core` is pure: no Node.js built-ins, no `vscode`, no network. I/O is injected.
- No native modules. Check new dependencies for install scripts and `.node` binaries.
- Output is deterministic: stable ordering, LF line endings, no timestamps.
- Decisions are recorded as short ADRs in `docs/decisions/`.
