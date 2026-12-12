import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';

export default defineConfig({
  plugins: [
    {
      // Same behaviour as esbuild's `text` loader for built-in templates
      name: 'liquid-text',
      transform(_code, id) {
        if (id.endsWith('.liquid')) {
          return { code: `export default ${JSON.stringify(readFileSync(id, 'utf8'))};`, map: null };
        }
        return undefined;
      },
    },
  ],
  test: {
    include: ['packages/*/test/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'packages/vscode/test/integration/**'],
    testTimeout: 30000,
  },
});
