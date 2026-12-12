# 0002 – Internal workspace packages without per-package builds

## Context

The monorepo has ten packages. Only three things are deliverables: the CLI (standalone executable and
`pinmapr.cjs`), the VS Code extension and its webview. Emitting `.js` + `.d.ts` per package would add
a build graph that nobody consumes.

## Decision

- Workspace packages are "internal packages": `exports` points at `src/index.ts`.
- One root `tsconfig.json` type-checks all packages (`tsc` with `noEmit`, `moduleResolution: Bundler`).
  The webview has its own check (`svelte-check`).
- esbuild bundles the deliverables; Vitest runs TypeScript directly; scripts run with `tsx`.
- `pnpm build` = type-check + bundles of the deliverables + contracts up-to-date check.
- TypeScript is pinned to 6.0.x because `typescript-eslint` does not support TypeScript 7 yet.
- pnpm 10 is pinned; only `esbuild` and `bun` may run install scripts (`onlyBuiltDependencies`).

## Consequences

No stale `dist/` folders between packages and fast iteration. Packages cannot be published to a
registry as-is, which matches the distribution decision (no registry).
