import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { Command } from 'commander';
import { parse } from 'yaml';
import { deviceSha256, devicePath, integrityOf, parseDevice, validateBoard } from '@pinmapr/core';
import { compareHeaders, formatComparison, parseHeaderPins } from '@pinmapr/codegen';
import { checkProfile, guessProfile, importCsv, ImportError, profileToYaml } from '@pinmapr/tabular';
import { CliError, displayPath, findProjectRoot, readText, writeText, type CliIO } from '../io';
import { formatText } from '../format';
import { findPacks } from './pack';

interface ImportOptions {
  profile?: string;
  device?: string;
  output?: string;
  name?: string;
  pack?: string;
  from?: string;
  root?: string;
  initProfile?: string;
  force?: boolean;
}

function readBytes(io: CliIO, file: string): Uint8Array {
  try {
    return new Uint8Array(readFileSync(resolve(io.cwd, file)));
  } catch {
    throw new CliError(`File not found: ${file}`, 2);
  }
}

export function registerMigrate(program: Command, io: CliIO, setExit: (code: number) => void): void {
  const imp = program.command('import').description('Import pin lists from other formats');
  imp
    .command('csv')
    .description('Create a board file from a CSV export of an old pin list')
    .argument('<file>', 'CSV file')
    .option('--profile <file>', 'mapping profile (YAML)')
    .option('--init-profile <file>', 'guess a profile from the CSV and write it (no import)')
    .option('--device <part>', 'device part number, e.g. STM32H743ZITx (must be vendored with `pack add`)')
    .option('-o, --output <file>', 'board file to write (default: <csv name>.pinmap.yaml)')
    .option('--name <name>', 'board name (default: from the CSV file name)')
    .option(
      '--pack <ref>',
      'device.pack value, e.g. stm32h7@2026.12.0 (default: looked up in --from/$PINMAPR_DATA)',
    )
    .option('--from <dir>', 'data packs, used to find the pack version of the device')
    .option('--root <dir>', 'project root')
    .option('--force', 'overwrite existing files')
    .action((file: string, options: ImportOptions) => {
      const bytes = readBytes(io, file);
      const stem = basename(file)
        .replace(/\.[^.]*$/, '')
        .replace(/\.cp1252$/, '');
      if (options.initProfile) {
        const out = resolve(io.cwd, options.initProfile);
        if (readText(out) !== undefined && !options.force)
          throw new CliError(`${options.initProfile} exists; use --force.`);
        const guess = guessProfile(bytes);
        writeText(out, profileToYaml(guess, basename(file)));
        io.stdout(guess.notes.map((n) => `  ${n}\n`).join('') + `wrote ${displayPath(io.cwd, out)}\n`);
        setExit(0);
        return;
      }
      if (!options.profile) throw new CliError('--profile is required (create one with --init-profile).', 2);
      if (!options.device) throw new CliError('--device is required.', 2);
      const profileText = readText(resolve(io.cwd, options.profile));
      if (profileText === undefined) throw new CliError(`Profile not found: ${options.profile}`, 2);

      const output = resolve(io.cwd, options.output ?? `${stem}.pinmap.yaml`);
      const root = options.root ? resolve(io.cwd, options.root) : findProjectRoot(dirname(output));
      const deviceText = readText(join(root, devicePath(options.device)));
      if (deviceText === undefined) {
        throw new CliError(
          `${devicePath(options.device)} not found in ${displayPath(io.cwd, root)}. Run \`pinmapr pack add ${options.device}\` first.`,
        );
      }
      const device = parseDevice(deviceText, devicePath(options.device));
      let pack = options.pack;
      const packDir = options.from ?? io.env['PINMAPR_DATA'];
      if (!pack && packDir) {
        const hash = deviceSha256(deviceText);
        const hit = findPacks(resolve(io.cwd, packDir)).find((p) =>
          p.pack.devices.some((d) => d.sha256 === hash),
        );
        if (hit) pack = `${hit.pack.name}@${hit.pack.version}`;
      }
      if (!pack) {
        throw new CliError(
          'Cannot determine the data pack version; pass --pack <name>@<version> or --from <data dir>.',
          2,
        );
      }

      const reportPath = output.replace(/\.pinmap\.yaml$/, '') + '.import-report.md';
      for (const p of [output, reportPath]) {
        if (readText(p) !== undefined && !options.force)
          throw new CliError(`${displayPath(io.cwd, p)} exists; use --force.`);
      }
      let result;
      try {
        const profile = checkProfile(parse(profileText), options.profile);
        result = importCsv({
          bytes,
          fileName: basename(file),
          profile,
          device,
          pack,
          integrity: integrityOf(deviceText),
          boardName: options.name ?? stem.replace(/[^A-Za-z0-9_-]+/g, '-'),
          reportName: basename(reportPath),
        });
      } catch (e) {
        if (e instanceof ImportError) throw new CliError(e.message, 2);
        throw e;
      }
      writeText(output, result.boardText);
      writeText(reportPath, result.report);
      const boardFile = displayPath(io.cwd, output);
      const validation = validateBoard({ boardText: result.boardText, boardFile, deviceText });
      const n = (s: string) => result.rows.filter((r) => r.status === s).length;
      io.stdout(
        `wrote ${boardFile} (${n('imported')} imported, ${n('todo')} with TODO, ${n('skipped')} skipped, ${n('filtered')} filtered)\n` +
          `wrote ${displayPath(io.cwd, reportPath)}\n`,
      );
      io.stdout(formatText([{ file: boardFile, diagnostics: validation.diagnostics, suppressed: 0 }]));
      setExit(0);
    });

  program
    .command('compare-header')
    .description('Compare two generated C++ headers pin by pin')
    .argument('<old>', 'reference header (e.g. from the old Excel workflow)')
    .argument('<new>', 'header generated by PinmapR')
    .option('--accept <file>', 'YAML with reviewed, intended differences: `accepted: { PA9: reason }`')
    .action((oldFile: string, newFile: string, options: { accept?: string }) => {
      const oldText = readText(resolve(io.cwd, oldFile));
      const newText = readText(resolve(io.cwd, newFile));
      if (oldText === undefined) throw new CliError(`File not found: ${oldFile}`, 2);
      if (newText === undefined) throw new CliError(`File not found: ${newFile}`, 2);
      let accepted: Record<string, string> = {};
      if (options.accept) {
        const text = readText(resolve(io.cwd, options.accept));
        if (text === undefined) throw new CliError(`File not found: ${options.accept}`, 2);
        accepted = (parse(text) as { accepted?: Record<string, string> } | null)?.accepted ?? {};
      }
      const diffs = compareHeaders(oldText, newText, accepted);
      const count = new Set([...parseHeaderPins(oldText).keys(), ...parseHeaderPins(newText).keys()]).size;
      if (count === 0)
        throw new CliError('No pin declarations (`using PXn = ...<...>;`) found in either header.');
      io.stdout(formatComparison(diffs, oldFile, newFile, count));
      setExit(diffs.some((d) => d.accepted === undefined) ? 1 : 0);
    });
}
