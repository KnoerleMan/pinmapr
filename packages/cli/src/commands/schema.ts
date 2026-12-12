import { resolve } from 'node:path';
import type { Command } from 'commander';
import { deviceBoardSchema, devicePath, parseDevice } from '@pinmapr/core';
import { stableStringify } from '@pinmapr/model';
import { CliError, displayPath, writeText, type CliIO } from '../io';
import { loadProject } from '../project';

export function registerSchema(program: Command, io: CliIO, setExit: (code: number) => void): void {
  program
    .command('schema')
    .description('Write a device-specific JSON Schema for a board (pins and functions as enums)')
    .argument('<board>', 'board file')
    .option('-o, --output <file>', 'output file (default: stdout)')
    .option('--root <dir>', 'project root')
    .action((board: string, options: { output?: string; root?: string }) => {
      const project = loadProject(io, board, options);
      const part = project.result.loaded.board?.device.part;
      if (!part) throw new CliError(`${project.boardFile}: cannot read device.part.`);
      if (project.deviceText === undefined) {
        throw new CliError(`${devicePath(part)} not found. Run \`pinmapr pack add ${part}\`.`);
      }
      const text = stableStringify(deviceBoardSchema(parseDevice(project.deviceText, devicePath(part))));
      if (options.output) {
        const out = resolve(io.cwd, options.output);
        writeText(out, text);
        io.stdout(`wrote ${displayPath(io.cwd, out)}\n`);
      } else io.stdout(text);
      setExit(0);
    });
}
