# Progress

Status of the milestones in `docs/phase-1-backlog.md` and `docs/phase-2-backlog.md`.

| Milestone | Status |
| --- | --- |
| M0 – Repository bootstrap | done |
| M1 – Model and contracts | done |
| M2 – STM32 importer | open |
| M3 – Core | open |
| M4 – CLI basics | open |
| M5 – Code generation | open |
| M6 – Migration | open |
| M7 – Reports | open |
| M8 – Standalone executables and release | open |
| M9 – Extension skeleton and text editor support | open |
| M10 – Visual editor | open |
| M11 – Code preview | open |
| M12 – Data packs from the extension | open |
| M13 – Package view | open |
| M14 – Packaging and review | open |

## What works

- M0: pnpm workspace with ten packages, strict TypeScript, ESLint + Prettier, Vitest, esbuild,
  CI for GitHub Actions and Azure Pipelines.

- M1: TypeBox schemas `board-1`, `device-1`, `context-1`, `config-1`, `codegen-1` in `packages/model`;
  `pnpm contracts:generate` writes `contracts/`, `pnpm build` fails if they are stale. Example board
  `examples/sensorboard/sensorboard.pinmap.yaml`.

## Known gaps

- The dev container was not rebuilt from scratch in this session (the work ran inside an already
  running container); all required tools (`node`, `pnpm`, `python3`, `g++`, `xvfb-run`, `gh`,
  `claude`) were verified to be present.
- CI definitions have not run on GitHub or Azure yet (no push from the development session).
