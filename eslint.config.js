import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-test/**',
      'sources/**',
      'data/**',
      '.pnpm-store/**',
      '**/.vscode-test/**',
      '**/*.svelte',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // core must stay pure: no node built-ins, no vscode
    files: [
      'packages/core/src/**',
      'packages/model/src/**',
      'packages/codegen/src/**',
      'packages/reports/src/**',
      'packages/tabular/src/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*', 'fs', 'path', 'vscode'], message: 'Pure package: inject I/O instead.' },
          ],
        },
      ],
    },
  },
  prettier,
);
