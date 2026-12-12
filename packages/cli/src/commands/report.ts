import { basename, resolve } from 'node:path';
import type { Command } from 'commander';
import { buildContext, ContextError } from '@pinmapr/codegen';
import { REPORT_FORMATS, renderReport, type ReportFormat } from '@pinmapr/reports';
import { CliError, displayPath, writeText, type CliIO } from '../io';
import { loadProject } from '../project';
import { formatText } from '../format';

interface Options {
  format: ReportFormat;
  output?: string;
  root?: string;
  assignedOnly?: boolean;
  delimiter?: string;
}

export function registerReport(program: Command, io: CliIO, setExit: (code: number) => void): void {
  program
    .command('report')
    .description('Write a pin table (pin, position, signal, function, AF, electrical settings, note)')
    .argument('<board>', 'board file')
    .option('-f, --format <format>', `${REPORT_FORMATS.join('|')}`, 'md')
    .option('-o, --output <file>', 'output file (default: stdout)')
    .option('--assigned-only', 'only pins with a signal or a reservation')
    .option('--delimiter <char>', 'CSV delimiter', ',')
    .option('--root <dir>', 'project root')
    .action((board: string, options: Options) => {
      if (!REPORT_FORMATS.includes(options.format)) {
        throw new CliError(
          `Unknown format '${options.format}'. Use one of: ${REPORT_FORMATS.join(', ')}.`,
          2,
        );
      }
      const project = loadProject(io, board, { root: options.root });
      let context;
      try {
        context = buildContext({
          result: project.result,
          boardFile: basename(project.boardPath),
          boardText: project.boardText,
          deviceText: project.deviceText ?? '',
        });
      } catch (e) {
        if (!(e instanceof ContextError)) throw e;
        io.stderr(
          formatText([{ file: project.boardFile, diagnostics: project.result.diagnostics, suppressed: 0 }]),
        );
        throw new CliError(e.message);
      }
      const text = renderReport(options.format, context, {
        assignedOnly: Boolean(options.assignedOnly),
        delimiter: options.delimiter ?? ',',
      });
      if (options.output) {
        const out = resolve(io.cwd, options.output);
        writeText(out, text);
        io.stdout(`wrote ${displayPath(io.cwd, out)}\n`);
      } else io.stdout(text);
      setExit(0);
    });
}
