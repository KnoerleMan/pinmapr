// Bundles the board editor webview (Svelte 5 + VSCode Elements) into dist/: main.js, main.css and the
// codicon font. The extension build copies dist/ into packages/vscode/dist/webview/.
import { build } from 'esbuild';
import sveltePlugin from 'esbuild-svelte';
import svelteConfig from '../svelte.config.js';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const pkgDir = join(import.meta.dirname, '..');
const out = join(pkgDir, 'dist');
const production = process.argv.includes('--production');

await build({
  entryPoints: [join(pkgDir, 'src', 'main.ts')],
  outfile: join(out, 'main.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: production,
  sourcemap: production ? false : 'inline',
  legalComments: 'eof',
  conditions: ['svelte', 'browser'],
  mainFields: ['svelte', 'browser', 'module', 'main'],
  plugins: [
    sveltePlugin({
      compilerOptions: { css: 'external' },
      filterWarnings: svelteConfig.compilerOptions.warningFilter,
    }),
  ],
  logLevel: 'warning',
});

mkdirSync(out, { recursive: true });
const require = createRequire(import.meta.url);
const codicons = join(dirname(require.resolve('@vscode/codicons/package.json')), 'dist');
copyFileSync(join(codicons, 'codicon.css'), join(out, 'codicon.css'));
copyFileSync(join(codicons, 'codicon.ttf'), join(out, 'codicon.ttf'));
console.log('built webview dist/main.js');
