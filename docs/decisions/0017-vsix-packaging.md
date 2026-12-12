# 0017 – VSIX packaging without @vscode/vsce

## Context

M14 asks for a VSIX "via `@vscode/vsce`". vsce 4 depends on `@napi-rs/keyring` (native module, for
marketplace credentials) and `@vscode/vsce-sign` (postinstall script downloading a platform binary).
CLAUDE.md forbids native modules and asks to check install scripts. We never publish to the
marketplace, so none of that is needed.

## Decision

- `packages/vscode/scripts/package.ts` writes the VSIX itself with fflate (already a dependency): the
  production bundles (minified, no source maps) under `extension/`, a `package.json` without
  dependencies and scripts, README, LICENSE, `extension.vsixmanifest` and `[Content_Types].xml` in the
  format vsce writes. Entries are sorted with fixed timestamps, so the VSIX is reproducible.
- `pnpm test:vsix` packages and runs the full VS Code integration suite against the unpacked VSIX, not
  the development build. CI and Azure Pipelines run this and keep the VSIX as a build artifact; the
  release workflow checks that the tag matches the extension version and attaches the VSIX to the
  draft release. Manually installing it in VS Code 1.100 (`--install-extension`) works.
- The VSIX is unpacked rather than installed in tests: inside the dev container `code` forwards to the
  developer's own VS Code.

## Consequences

No marketplace features (signing, publishing, `vsce ls`). If the extension is ever published to a
marketplace, `vsce publish` can be added in a separate, isolated job.
