// Runs the integration tests in a real VS Code (@vscode/test-electron), under xvfb on headless Linux.
// The workspace is a temporary copy of examples/sensorboard; pinmapr.dataPath points at data/.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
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
  JSON.stringify({ 'pinmapr.dataPath': join(repoRoot, 'data') }, null, 2),
);

let code = 0;
try {
  await runTests({
    version: process.env['PINMAPR_VSCODE_VERSION'] ?? VSCODE_VERSION,
    cachePath: join(repoRoot, '.vscode-test'),
    extensionDevelopmentPath: pkgDir,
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
