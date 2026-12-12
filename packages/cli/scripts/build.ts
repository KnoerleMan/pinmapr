// Bundles the CLI into dist/pinmapr.cjs (single file, runs on Node.js >= 22 and Bun).
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const pkgDir = join(import.meta.dirname, '..');
const version = (JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { version: string })
  .version;

await build({
  entryPoints: [join(pkgDir, 'src', 'bin.ts')],
  outfile: join(pkgDir, 'dist', 'pinmapr.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  minify: false,
  legalComments: 'eof',
  banner: { js: '#!/usr/bin/env node' },
  define: { __PINMAPR_VERSION__: JSON.stringify(version) },
  loader: { '.liquid': 'text' },
  logLevel: 'warning',
});
console.log(`built dist/pinmapr.cjs (${version})`);
