import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/main';
import { fixtures, repoRoot } from '../../../test/helpers/golden';

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Run the CLI in-process, or the executable named by PINMAPR_BIN (a compiled binary or pinmapr.cjs).
 * The same tests therefore cover the source, the bundle and the standalone executables.
 */
export async function cli(args: string[], cwd: string, env: Record<string, string> = {}): Promise<CliResult> {
  const bin = process.env['PINMAPR_BIN'];
  if (bin) {
    const cmd = bin.endsWith('.cjs') ? process.execPath : bin;
    const argv = bin.endsWith('.cjs') ? [bin, ...args] : args;
    const r = spawnSync(cmd, argv, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PINMAPR_DATA: '', ...env },
    });
    if (r.error) throw r.error;
    return {
      code: r.status ?? -1,
      stdout: r.stdout.replace(/\r\n/g, '\n'),
      stderr: r.stderr.replace(/\r\n/g, '\n'),
    };
  }
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd,
    env: { ...(process.env as Record<string, string>), PINMAPR_DATA: '', ...env },
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
  });
  return { code, stdout, stderr };
}

export const dataDir = join(repoRoot, 'data');
export const exampleDir = join(repoRoot, 'examples', 'sensorboard');

/** A temporary copy of the example project, plus the broken board. */
export function tempProject(): {
  dir: string;
  cleanup: () => void;
  read: (p: string) => string;
  write: (p: string, t: string) => void;
} {
  // Same layout as examples/: <tmp>/sensorboard next to <tmp>/generators.
  const base = mkdtempSync(join(tmpdir(), 'pinmapr-'));
  const dir = join(base, 'sensorboard');
  cpSync(exampleDir, dir, { recursive: true });
  cpSync(join(exampleDir, '..', 'generators'), join(base, 'generators'), { recursive: true });
  cpSync(join(fixtures, 'cli', 'broken.pinmap.yaml'), join(dir, 'broken.pinmap.yaml'));
  return {
    dir,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
    read: (p) => readFileSync(join(dir, p), 'utf8'),
    write: (p, t) => writeFileSync(join(dir, p), t),
  };
}
