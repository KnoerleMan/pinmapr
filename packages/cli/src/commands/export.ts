import { basename, resolve } from 'node:path';
import type { Command } from 'commander';
import { stringify } from 'yaml';
import { stableStringify, sortKeys } from '@pinmapr/model';
import { buildContext, ContextError } from '@pinmapr/codegen';
import { CliError, displayPath, writeText, type CliIO } from '../io';
import { loadProject } from '../project';
import { formatText } from '../format';

export function registerExport(program: Command, io: CliIO, setExit: (code: number) => void): void {
  program
    .command('export')
    .description('Write the generator context (pinmapr-context/1) of a board')
    .argument('<board>', 'board file')
    .option('-f, --format <format>', 'json|yaml', 'json')
    .option('-o, --output <file>', 'output file (default: stdout)')
    .option('--root <dir>', 'project root')
    .action((board: string, options: { format: string; output?: string; root?: string }) => {
      if (options.format !== 'json' && options.format !== 'yaml') {
        throw new CliError(`Unknown format '${options.format}'. Use json or yaml.`, 2);
      }
      const project = loadProject(io, board, options);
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
      const text =
        options.format === 'json' ? stableStringify(context) : stringify(sortKeys(context), { lineWidth: 0 });
      if (options.output) {
        const out = resolve(io.cwd, options.output);
        writeText(out, text);
        io.stdout(`wrote ${displayPath(io.cwd, out)}\n`);
      } else io.stdout(text);
      setExit(0);
    });
}
