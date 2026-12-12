// Collects the release assets into dist/release/: standalone executables, pinmapr.cjs, data pack zips,
// the VSIX (if built) and SHA256SUMS. Zips are deterministic (sorted entries, fixed timestamps).
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { zipSync, type Zippable } from 'fflate';
import { parse } from 'yaml';

const root = join(import.meta.dirname, '..');
const out = join(root, 'dist', 'release');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const FIXED_TIME = new Date('1980-01-01T00:00:00Z');

function filesBelow(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() ? filesBelow(join(dir, e.name)) : [join(dir, e.name)]));
}

export function zipPack(packDir: string, name: string): Uint8Array {
  const entries: Zippable = {};
  for (const sub of ['pack.yaml', 'devices', 'patches', 'crosscheck']) {
    const path = join(packDir, sub);
    if (!existsSync(path)) continue;
    const files = statSync(path).isDirectory() ? filesBelow(path) : [path];
    for (const f of files) {
      entries[`${name}/${relative(packDir, f).split('\\').join('/')}`] = [
        readFileSync(f),
        { mtime: FIXED_TIME, level: 9 },
      ];
    }
  }
  return zipSync(entries);
}

const assets: string[] = [];
const copy = (from: string, name: string) => {
  if (!existsSync(from)) return;
  copyFileSync(from, join(out, name));
  assets.push(name);
};

const bin = join(root, 'packages', 'cli', 'dist', 'bin');
if (existsSync(bin)) for (const f of readdirSync(bin).sort()) copy(join(bin, f), f);
copy(join(root, 'packages', 'cli', 'dist', 'pinmapr.cjs'), 'pinmapr.cjs');
const vsixDir = join(root, 'packages', 'vscode', 'dist');
if (existsSync(vsixDir))
  for (const f of readdirSync(vsixDir).filter((f) => f.endsWith('.vsix'))) copy(join(vsixDir, f), f);

for (const name of readdirSync(join(root, 'data')).sort()) {
  const packDir = join(root, 'data', name);
  if (!existsSync(join(packDir, 'pack.yaml'))) continue;
  const pack = parse(readFileSync(join(packDir, 'pack.yaml'), 'utf8')) as { name: string; version: string };
  const file = `pinmapr-data-${pack.name}-${pack.version}.zip`;
  writeFileSync(join(out, file), zipPack(packDir, pack.name));
  assets.push(file);
}

const sums = assets
  .sort()
  .map(
    (f) =>
      `${createHash('sha256')
        .update(readFileSync(join(out, f)))
        .digest('hex')}  ${f}`,
  )
  .join('\n');
writeFileSync(join(out, 'SHA256SUMS'), sums + '\n');
console.log(`dist/release: ${assets.length} assets + SHA256SUMS\n${sums}`);
