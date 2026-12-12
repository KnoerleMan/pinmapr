// Bundles the extension host (dist/extension.cjs) and copies the board schema for yamlValidation.
import { build } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const pkgDir = join(import.meta.dirname, '..');
const repoRoot = join(pkgDir, '..', '..');
const production = process.argv.includes('--production');

await build({
  entryPoints: [join(pkgDir, 'src', 'extension.ts')],
  outfile: join(pkgDir, 'dist', 'extension.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vscode'],
  minify: production,
  sourcemap: production ? false : 'linked',
  legalComments: 'eof',
  loader: { '.liquid': 'text' },
  logLevel: 'warning',
});

mkdirSync(join(pkgDir, 'dist', 'schemas'), { recursive: true });
copyFileSync(
  join(repoRoot, 'contracts', 'board-1.schema.json'),
  join(pkgDir, 'dist', 'schemas', 'board-1.schema.json'),
);
// The board editor webview, built by packages/webview (a dependency, so it is built first).
const webview = join(repoRoot, 'packages', 'webview', 'dist');
if (!existsSync(join(webview, 'main.js')))
  throw new Error('packages/webview is not built; run `pnpm build`.');
cpSync(webview, join(pkgDir, 'dist', 'webview'), { recursive: true });
console.log('built dist/extension.cjs');
