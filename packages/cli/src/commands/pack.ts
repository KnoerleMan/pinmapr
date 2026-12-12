import { join, resolve } from 'node:path';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Command } from 'commander';
import { parse } from 'yaml';
import {
  DEVICE_DIR,
  devicePath,
  findPackDevice,
  integrityOf,
  packFromReader,
  packsFromZip,
  parseDevice,
  readPackDevice,
  deviceSha256,
  updateBoardDevice,
  DeviceError,
  PackError,
  type PackSource,
} from '@pinmapr/core';
import {
  CliError,
  displayPath,
  findBoards,
  findProjectRoot,
  isDir,
  readText,
  writeText,
  type CliIO,
} from '../io';

function folderPack(dir: string): PackSource | undefined {
  if (!isDir(dir)) return undefined;
  return packFromReader(dir, (file) => readText(join(dir, file)));
}

function zipPacks(path: string): PackSource[] {
  return packsFromZip(new Uint8Array(readFileSync(path)), path);
}

/** Packs at `path`: a zip, a pack folder (`pack.yaml`) or a folder of pack folders or zips. */
export function findPacks(path: string): PackSource[] {
  try {
    if (path.toLowerCase().endsWith('.zip')) return zipPacks(path);
    const direct = folderPack(path);
    if (direct) return [direct];
    if (!isDir(path)) return [];
    return readdirSync(path)
      .sort()
      .flatMap((name) => {
        const child = join(path, name);
        if (name.toLowerCase().endsWith('.zip')) return zipPacks(child);
        const p = folderPack(child);
        return p ? [p] : [];
      });
  } catch (e) {
    if (e instanceof PackError) throw new CliError(e.message);
    throw e;
  }
}

export function packSourceDir(io: CliIO, from: string | undefined): string {
  const dir = from ?? io.env['PINMAPR_DATA'];
  if (!dir) {
    throw new CliError(
      'No data pack location. Pass --from <dir> (a pack folder or a folder of packs) or set PINMAPR_DATA.',
      2,
    );
  }
  const abs = resolve(io.cwd, dir);
  if (!isDir(abs) && !existsSync(abs)) throw new CliError(`Data pack location not found: ${dir}`, 2);
  return abs;
}

interface AddOptions {
  from?: string;
  root?: string;
  board?: string[];
}

interface VerifyOptions {
  root?: string;
  board?: string[];
  from?: string;
}

export function registerPack(program: Command, io: CliIO, setExit: (code: number) => void): void {
  const pack = program.command('pack').description('Manage vendored device data (.pinmapr/devices/)');

  pack
    .command('add')
    .description('Vendor device files from a data pack into .pinmapr/devices/')
    .argument('<parts...>', 'device part numbers, e.g. STM32H743ZITx')
    .option('--from <path>', 'data pack: folder, zip, or folder of packs (default: $PINMAPR_DATA)')
    .option('--root <dir>', 'project root (default: nearest directory with .pinmapr/ or .git)')
    .option('--board <file...>', 'board files whose device.pack and device.integrity are updated')
    .action((parts: string[], options: AddOptions) => {
      const packs = findPacks(packSourceDir(io, options.from));
      const root = options.root ? resolve(io.cwd, options.root) : findProjectRoot(io.cwd);
      for (const wanted of parts) {
        let device;
        try {
          device = readPackDevice(findPackDevice(packs, wanted));
        } catch (e) {
          if (e instanceof PackError) throw new CliError(e.message);
          throw e;
        }
        const target = join(root, devicePath(device.part));
        writeText(target, device.text);
        io.stdout(`added ${device.part} from ${device.packRef} -> ${displayPath(io.cwd, target)}\n`);
        io.stdout(`  integrity: ${device.integrity}\n`);
        for (const board of options.board ?? []) {
          const boardPath = resolve(io.cwd, board);
          const boardText = readText(boardPath);
          if (boardText === undefined) throw new CliError(`Board file not found: ${board}`, 2);
          const part = (parse(boardText) as { device?: { part?: string } } | null)?.device?.part;
          if (part !== device.part) continue;
          const updated = updateBoardDevice(boardText, device);
          if (updated !== boardText) {
            writeText(boardPath, updated);
            io.stdout(`  updated ${displayPath(io.cwd, boardPath)}\n`);
          }
        }
      }
      setExit(0);
    });

  pack
    .command('verify')
    .description('Check vendored device files against the boards (and optionally against a data pack)')
    .option('--root <dir>', 'project root (default: nearest directory with .pinmapr/ or .git)')
    .option('--board <file...>', 'board files to check (default: all *.pinmap.yaml below the root)')
    .option('--from <path>', 'also check that vendored files are identical to this data pack')
    .action((options: VerifyOptions) => {
      const root = options.root ? resolve(io.cwd, options.root) : findProjectRoot(io.cwd);
      const deviceDir = join(root, DEVICE_DIR);
      let failed = 0;
      const fail = (msg: string) => {
        failed++;
        io.stdout(`FAIL ${msg}\n`);
      };
      const files = isDir(deviceDir)
        ? readdirSync(deviceDir)
            .filter((f) => f.endsWith('.json'))
            .sort()
        : [];
      const packs = options.from ? findPacks(packSourceDir(io, options.from)) : [];
      for (const f of files) {
        const text = readText(join(deviceDir, f))!;
        try {
          const device = parseDevice(text, f);
          if (`${device.part}.json` !== f) {
            fail(`${f}: contains ${device.part}`);
            continue;
          }
          if (options.from) {
            const entry = packs.flatMap((p) => p.pack.devices).find((d) => d.part === device.part);
            if (!entry) fail(`${f}: not in the data pack`);
            else if (entry.sha256 !== deviceSha256(text)) fail(`${f}: differs from the data pack`);
            else io.stdout(`OK   ${f} matches the data pack\n`);
          }
        } catch (e) {
          if (e instanceof DeviceError) fail(e.message);
          else throw e;
        }
      }
      const boards = options.board?.map((b) => resolve(io.cwd, b)) ?? findBoards(root);
      for (const boardPath of boards) {
        const boardText = readText(boardPath);
        const shown = displayPath(io.cwd, boardPath);
        if (boardText === undefined) {
          fail(`${shown}: not found`);
          continue;
        }
        let device: { part?: unknown; integrity?: unknown } | undefined;
        try {
          device = (parse(boardText) as { device?: { part?: unknown; integrity?: unknown } } | null)?.device;
        } catch {
          fail(`${shown}: invalid YAML`);
          continue;
        }
        if (typeof device?.part !== 'string') {
          fail(`${shown}: no device.part`);
          continue;
        }
        const text = readText(join(root, devicePath(device.part)));
        if (text === undefined) fail(`${shown}: ${devicePath(device.part)} is missing`);
        else if (device.integrity === undefined)
          fail(`${shown}: no device.integrity (expected ${integrityOf(text)})`);
        else if (device.integrity !== integrityOf(text))
          fail(`${shown}: ${devicePath(device.part)} does not match device.integrity`);
        else io.stdout(`OK   ${shown} -> ${devicePath(device.part)}\n`);
      }
      if (files.length === 0 && boards.length === 0) io.stdout('nothing to verify\n');
      io.stdout(failed ? `${failed} problem(s)\n` : 'all vendored device files verified\n');
      setExit(failed ? 1 : 0);
    });
}
