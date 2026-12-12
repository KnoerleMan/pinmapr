// Imports STM32 device data from the STM32_open_pin_data submodule into data/<pack>/.
// Usage: tsx packages/vendors/scripts/import-stm32.ts [--check] [data/<pack> ...]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import {
  applyPatches,
  buildDevice,
  buildPackFiles,
  checkPatch,
  expandRefName,
  parseGpioModesXml,
  parseMcuXml,
  type StAfTable,
} from '../src/index';

export const repoRoot = join(import.meta.dirname, '..', '..', '..');

interface ImportConfig {
  pack: string;
  version: string;
  include: string[];
  source: string;
}

const glob = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);

/** Import one pack. Returns the files (relative to the pack folder) and their expected content. */
export function importPack(packDir: string): Map<string, string> {
  const config = parse(readFileSync(join(packDir, 'import.yaml'), 'utf8')) as ImportConfig;
  const sourceDir = join(repoRoot, config.source);
  if (!existsSync(join(sourceDir, 'mcu'))) {
    throw new Error(`${config.source} is missing. Run: git submodule update --init`);
  }
  const commit = execFileSync('git', ['-C', sourceDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const license = readFileSync(join(sourceDir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim();
  const notices = new Set<string>();
  const read = (path: string) => {
    const xml = readFileSync(join(sourceDir, path), 'utf8');
    const header = /<!--\s*(Copyright[^>]*?)\s*-->/.exec(xml);
    if (header) notices.add(header[1]!);
    return xml;
  };

  const patchDir = join(packDir, 'patches');
  const patches = existsSync(patchDir)
    ? readdirSync(patchDir)
        .filter((f) => f.endsWith('.yaml'))
        .sort()
        .map((f) => checkPatch(parse(readFileSync(join(patchDir, f), 'utf8')), f))
    : [];

  const include = config.include.map(glob);
  const afTables = new Map<string, StAfTable>();
  const devices = [];
  for (const file of readdirSync(join(sourceDir, 'mcu')).sort()) {
    if (!file.endsWith('.xml')) continue;
    const refName = file.slice(0, -4);
    const parts = expandRefName(refName).filter((p) => include.some((re) => re.test(p)));
    if (parts.length === 0) continue;
    const mcu = parseMcuXml(read(`mcu/${file}`));
    const modesFile = `mcu/IP/GPIO-${mcu.gpioVersion}_Modes.xml`;
    let afTable = afTables.get(modesFile);
    if (!afTable) {
      afTable = parseGpioModesXml(read(modesFile));
      afTables.set(modesFile, afTable);
    }
    for (const part of parts) {
      const device = buildDevice(mcu, afTable, { part, commit, files: [`mcu/${file}`, modesFile] });
      devices.push(applyPatches(device, patches));
    }
  }
  if (devices.length === 0) throw new Error(`${packDir}: no device matches ${config.include.join(', ')}`);

  const notice =
    [...notices]
      .sort()
      .map((n) => `Source file notice: ${n}`)
      .join('\n') + `\n\n${license}\n`;
  return buildPackFiles({
    name: config.pack,
    version: config.version,
    vendor: 'st',
    source: {
      dataset: 'STMicroelectronics/STM32_open_pin_data',
      url: 'https://github.com/STMicroelectronics/STM32_open_pin_data',
      commit,
    },
    license: 'BSD-3-Clause',
    notice,
    devices,
  });
}

/** Compare expected files with the pack folder. Returns human-readable differences. */
export function diffPack(packDir: string, files: Map<string, string>): string[] {
  const diffs: string[] = [];
  for (const [file, content] of files) {
    const path = join(packDir, file);
    if (!existsSync(path)) diffs.push(`missing ${file}`);
    else if (readFileSync(path, 'utf8') !== content) diffs.push(`changed ${file}`);
  }
  const devDir = join(packDir, 'devices');
  if (existsSync(devDir)) {
    for (const f of readdirSync(devDir)) if (!files.has(`devices/${f}`)) diffs.push(`stale devices/${f}`);
  }
  return diffs;
}

function main(): void {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  let packs = args.filter((a) => !a.startsWith('--')).map((p) => join(process.cwd(), p));
  if (packs.length === 0) {
    const dataDir = join(repoRoot, 'data');
    packs = readdirSync(dataDir)
      .map((d) => join(dataDir, d))
      .filter((d) => existsSync(join(d, 'import.yaml')));
  }
  let failed = false;
  for (const packDir of packs) {
    const files = importPack(packDir);
    const name = relative(repoRoot, packDir);
    if (check) {
      const diffs = diffPack(packDir, files);
      if (diffs.length) {
        failed = true;
        console.error(`${name}: out of date\n  ${diffs.join('\n  ')}`);
      } else console.log(`${name}: up to date (${files.size - 1} devices)`);
      continue;
    }
    const devDir = join(packDir, 'devices');
    if (existsSync(devDir)) rmSync(devDir, { recursive: true });
    for (const [file, content] of files) {
      mkdirSync(dirname(join(packDir, file)), { recursive: true });
      writeFileSync(join(packDir, file), content);
    }
    console.log(`${name}: wrote ${files.size - 1} devices`);
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
