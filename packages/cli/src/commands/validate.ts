import type { Command } from 'commander';
import { DIAGNOSTIC_FORMATS, formatDiagnostics, type DiagnosticFormat, type FileReport } from '../format';
import { CliError, writeText, type CliIO } from '../io';
import { loadProject } from '../project';
import { readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', 'out']);

/** All `*.pinmap.yaml` below `dir`, sorted, skipping hidden folders and build output. */
export function findBoards(dir: string, base = dir): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIP.has(entry.name))
        found.push(...findBoards(join(dir, entry.name), base));
    } else if (entry.name.endsWith('.pinmap.yaml')) {
      found.push(relative(base, join(dir, entry.name)).split('\\').join('/'));
    }
  }
  return found;
}

interface Options {
  format: DiagnosticFormat;
  output?: string;
  root?: string;
  config?: string;
  strict?: boolean;
}

export function registerValidate(program: Command, io: CliIO, setExit: (code: number) => void): void {
  program
    .command('validate')
    .description('Validate board files against their device data and rules')
    .argument('[boards...]', 'board files (default: every *.pinmap.yaml below the current directory)')
    .option('-f, --format <format>', `output format: ${DIAGNOSTIC_FORMATS.join('|')}`, 'text')
    .option('-o, --output <file>', 'write the report to a file instead of stdout')
    .option(
      '--root <dir>',
      'project root (default: nearest directory with .pinmapr/, pinmapr.config.yaml or .git)',
    )
    .option('--config <file>', 'configuration file (default: <root>/pinmapr.config.yaml)')
    .option('--strict', 'treat warnings as errors')
    .action((boards: string[], options: Options) => {
      if (!DIAGNOSTIC_FORMATS.includes(options.format)) {
        throw new CliError(
          `Unknown format '${options.format}'. Use one of: ${DIAGNOSTIC_FORMATS.join(', ')}.`,
          2,
        );
      }
      if (boards.length === 0) {
        boards = findBoards(io.cwd);
        if (boards.length === 0) throw new CliError('No *.pinmap.yaml below the current directory.', 2);
      }
      const reports: FileReport[] = boards.map((board) => {
        const project = loadProject(io, board, options);
        return {
          file: project.boardFile,
          diagnostics: project.result.diagnostics,
          suppressed: project.result.suppressed.length,
        };
      });
      const text = formatDiagnostics(options.format, reports);
      if (options.output) writeText(resolve(io.cwd, options.output), text);
      else io.stdout(text);
      const failing = reports.some((r) =>
        r.diagnostics.some((d) => d.severity === 'error' || (options.strict && d.severity === 'warning')),
      );
      setExit(failing ? 1 : 0);
    });
}
