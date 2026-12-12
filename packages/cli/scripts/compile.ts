// Compiles dist/pinmapr.cjs into standalone executables with `bun build --compile` (cross-compiled
// from Linux). Usage: tsx scripts/compile.ts [--only linux-x64,...]
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const pkgDir = join(import.meta.dirname, '..');
export const TARGETS = [
  { id: 'windows-x64', bun: 'bun-windows-x64', file: 'pinmapr-windows-x64.exe' },
  { id: 'linux-x64', bun: 'bun-linux-x64', file: 'pinmapr-linux-x64' },
  { id: 'linux-arm64', bun: 'bun-linux-arm64', file: 'pinmapr-linux-arm64' },
];

const onlyArg = process.argv.indexOf('--only');
const only = onlyArg >= 0 ? process.argv[onlyArg + 1]!.split(',') : undefined;
mkdirSync(join(pkgDir, 'dist', 'bin'), { recursive: true });

for (const t of TARGETS.filter((t) => !only || only.includes(t.id))) {
  const out = join(pkgDir, 'dist', 'bin', t.file);
  const args = [
    'build',
    join(pkgDir, 'dist', 'pinmapr.cjs'),
    '--compile',
    `--target=${t.bun}`,
    '--minify',
    '--sourcemap=none',
    // Users run the binary inside their firmware repos: never pick up their .env or bunfig.toml.
    '--no-compile-autoload-dotenv',
    '--no-compile-autoload-bunfig',
    `--outfile=${out}`,
  ];
  const r = spawnSync('bun', args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) {
    console.error(`bun build failed for ${t.id}`);
    process.exit(r.status ?? 1);
  }
  console.log(`${t.file}: ${(statSync(out).size / 1024 / 1024).toFixed(1)} MiB`);
}
