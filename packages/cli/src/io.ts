import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** Streams and environment of one CLI invocation (injectable for in-process tests). */
export interface CliIO {
  cwd: string;
  env: Record<string, string | undefined>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

/** Error with a message for the user and an exit code; no stack trace is printed. */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

export function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

/** Project root: the closest directory with `.pinmapr/`, `pinmapr.config.yaml` or `.git`. */
export function findProjectRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    if (
      isDir(join(dir, '.pinmapr')) ||
      existsSync(join(dir, 'pinmapr.config.yaml')) ||
      existsSync(join(dir, '.git'))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
}

/** Path for display: relative to cwd, forward slashes. */
export function displayPath(cwd: string, path: string): string {
  const rel = relative(cwd, path) || '.';
  return rel.split(sep).join('/');
}

/** All `*.pinmap.yaml` files below `root` (skips dot directories and node_modules). */
export function findBoards(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.pinmap.yaml')) out.push(path);
    }
  };
  walk(root);
  return out;
}

/** Normalize to LF; generated output is always LF. */
export const toLf = (text: string) => text.replace(/\r\n/g, '\n');
