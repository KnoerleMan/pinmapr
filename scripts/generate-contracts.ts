// Writes contracts/<name>.schema.json from packages/model. With --check, fails if any file is out of date.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contracts, stableStringify, toJsonSchema } from '@pinmapr/model';
import { schemaReference } from './schema-docs';

// Writes contracts/*.schema.json and the reference docs generated from the same schemas.
const root = join(import.meta.dirname, '..');
const dir = join(root, 'contracts');
const check = process.argv.includes('--check');
const expected = new Map<string, string>();
for (const [name, schema] of Object.entries(contracts)) {
  expected.set(`${name}.schema.json`, stableStringify(toJsonSchema(name, schema)));
}
const docs = new Map<string, string>([
  [
    join(root, 'docs', 'context.md'),
    schemaReference(
      'Generator context (`pinmapr-context/1`)',
      'Every generator receives this context: Liquid templates as variables (plus `options`), external commands as the JSON file `{context}`. Schema: [`contracts/context-1.schema.json`](../contracts/context-1.schema.json).',
      toJsonSchema('context-1', contracts['context-1']!),
    ),
  ],
  [
    join(root, 'docs', 'board-file.md'),
    schemaReference(
      'Board file reference (`pinmapr/board-1`)',
      'Fields of `*.pinmap.yaml`. Schema: [`contracts/board-1.schema.json`](../contracts/board-1.schema.json). For editor completion with the pins and functions of your device, run `pinmapr schema <board> -o .pinmapr/schema/<board>.schema.json` and reference it in a `# yaml-language-server: $schema=...` comment.',
      toJsonSchema('board-1', contracts['board-1']!),
    ),
  ],
]);

if (check) {
  const stale: string[] = [];
  for (const [file, content] of expected) {
    const path = join(dir, file);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) stale.push(file);
  }
  for (const [path, content] of docs) {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) stale.push(path.slice(root.length + 1));
  }
  const extra = existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.schema.json') && !expected.has(f))
    : [];
  if (stale.length || extra.length) {
    console.error(
      `contracts/ is out of date (${[...stale, ...extra].join(', ')}). Run: pnpm contracts:generate`,
    );
    process.exit(1);
  }
  console.log('contracts/ is up to date');
} else {
  mkdirSync(dir, { recursive: true });
  for (const [file, content] of expected) writeFileSync(join(dir, file), content);
  for (const [path, content] of docs) writeFileSync(path, content);
  console.log(`wrote ${expected.size} contracts and ${docs.size} reference docs`);
}
