# 0016 – Package view and browser tests of the webview

## Context

M13: draw the package with pins coloured by state; click selects, drag reassigns. Until now clicks
inside the webview were not automated (ADR 0013).

## Decision

- **Layout from the device data alone** (`webview/src/package.ts`, pure and unit-tested): packages whose
  positions are all ball names (`A1`, `AA12`) are drawn as a ball grid with JEDEC row order (no I, O, Q,
  S, X, Z); everything else as a quad package with numbered pins counterclockwise from the top of the
  left side (LQFP and QFN convention), labels outside the body showing the signal id or pin name. No
  per-package drawing data is needed; exposed pads or unusual numbering would need an addition.
- **Colours** from the theme's chart colours: assigned (blue), conflict (red: shared pin, error on its
  signal, or signal on a reserved pin), reserved (orange), free (grey), power and others (dim).
- **Interaction**: click selects the pin's signal (shared selection with the table and the search);
  pointer drag of an assigned pin highlights the valid targets (pins offering the function: green when
  free, yellow when used, everything else dimmed); dropping on a valid target sends `moveSignal`,
  anything else is ignored. Pins are keyed by position (power pins share names).
- **Browser tests**: `packages/webview/scripts/harness.ts` serves the built bundle with a VS Code-like
  theme and real state from the example board, simulating the host (`window.__posted`). Vitest drives
  it with Playwright's headless Chromium (devDependency; the browser is installed by the dev container
  and CI): handshake, rendering, filter and sort, remove, assign and move via search, drag in the
  package view. In CI the tests fail instead of being skipped if the bundle or browser is missing, so
  `pnpm build` now runs before `pnpm test` in all pipelines. The same harness writes the screenshots in
  `docs/images/` (`pnpm screenshots`).

## Consequences

The webview is covered end to end in a browser; the VS Code integration tests cover the host side of
the same protocol.
