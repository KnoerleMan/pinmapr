// Writes contracts/<name>.schema.json from packages/model. With --check, fails if any file is out of date.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contracts, stableStringify, toJsonSchema } from '@pinmapr/model';

const dir = join(import.meta.dirname, '..', 'contracts');
const check = process.argv.includes('--check');
const expected = new Map<string, string>();
for (const [name, schema] of Object.entries(contracts)) {
  expected.set(`${name}.schema.json`, stableStringify(toJsonSchema(name, schema)));
}

if (check) {
  const stale: string[] = [];
  for (const [file, content] of expected) {
    const path = join(dir, file);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) stale.push(file);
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
  console.log(`wrote ${expected.size} contracts`);
}
