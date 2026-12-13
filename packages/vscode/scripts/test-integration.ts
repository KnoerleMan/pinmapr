// Runs the integration tests in a real VS Code (@vscode/test-electron), under xvfb on headless Linux.
// The workspace is a temporary copy of examples/sensorboard; pinmapr.dataPath points at data/.
// `--vsix [file]` (default: the one `pnpm package` writes) runs the same tests against the packaged extension (unpacked from the VSIX) instead of
// the development build. The VSIX is unpacked rather than installed with `code --install-extension`:
// inside the dev container that command is forwarded to the developer's own VS Code.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { unzipSync } from 'fflate';
import { runTests } from '@vscode/test-electron';

export const VSCODE_VERSION = '1.100.0';

const pkgDir = join(import.meta.dirname, '..');
const repoRoot = join(pkgDir, '..', '..');

if (process.platform === 'linux' && !process.env['DISPLAY'] && !process.env['PINMAPR_UNDER_XVFB']) {
  const r = spawnSync('xvfb-run', ['-a', process.execPath, ...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, PINMAPR_UNDER_XVFB: '1' },
  });
  process.exit(r.status ?? 1);
}

await build({
  entryPoints: [join(pkgDir, 'test', 'integration', 'suite', 'index.ts')],
  outfile: join(pkgDir, 'dist-test', 'suite.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vscode', 'mocha'],
  sourcemap: 'inline',
  loader: { '.liquid': 'text' },
  logLevel: 'warning',
});

const tmp = mkdtempSync(join(tmpdir(), 'pinmapr-it-'));
const workspace = join(tmp, 'workspace');
mkdirSync(join(workspace, '.vscode'), { recursive: true });
cpSync(join(repoRoot, 'examples', 'sensorboard'), join(workspace, 'sensorboard'), { recursive: true });
cpSync(join(repoRoot, 'examples', 'generators'), join(workspace, 'generators'), { recursive: true });
writeFileSync(
  join(workspace, '.vscode', 'settings.json'),
  // No remote packs by default: the tests that need them set pinmapr.dataRepo themselves.
  JSON.stringify({ 'pinmapr.dataPath': join(repoRoot, 'data'), 'pinmapr.dataRepo': '' }, null, 2),
);

let extensionPath = pkgDir;
const vsixArg = process.argv.indexOf('--vsix');
if (vsixArg >= 0) {
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
  };
  const given = process.argv[vsixArg + 1];
  const vsix = given ? resolve(given) : join(pkgDir, 'dist', `${manifest.name}-${manifest.version}.vsix`);
  for (const [name, data] of Object.entries(unzipSync(readFileSync(vsix)))) {
    if (name.endsWith('/')) continue;
    const target = join(tmp, 'vsix', name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  extensionPath = join(tmp, 'vsix', 'extension');
  console.log(`testing the packaged extension from ${vsix}`);
}

let code = 0;
try {
  await runTests({
    version: process.env['PINMAPR_VSCODE_VERSION'] ?? VSCODE_VERSION,
    cachePath: join(repoRoot, '.vscode-test'),
    extensionDevelopmentPath: extensionPath,
    extensionTestsPath: join(pkgDir, 'dist-test', 'suite.cjs'),
    launchArgs: [
      workspace,
      '--disable-extensions',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${join(tmp, 'user-data')}`,
      `--extensions-dir=${join(tmp, 'extensions')}`,
    ],
  });
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  code = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
