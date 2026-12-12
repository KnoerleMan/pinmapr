import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';

export const repoRoot = join(import.meta.dirname, '..', '..');
export const fixtures = join(repoRoot, 'test', 'fixtures');

/** Compare `actual` with a golden file; `UPDATE_GOLDEN=1` rewrites it. */
export function expectGolden(path: string, actual: string): void {
  if (process.env['UPDATE_GOLDEN'] || !existsSync(path)) {
    if (!process.env['UPDATE_GOLDEN'] && process.env['CI']) throw new Error(`golden file missing: ${path}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, actual);
  }
  expect(actual).toBe(readFileSync(path, 'utf8'));
}
