import type { Command } from 'commander';
import { checkOrder, FormatError, formatOrder } from '@pinmapr/core';
import { CliError, displayPath, readText, writeText, type CliIO } from '../io';
import { findBoards } from './validate';
import { resolve } from 'node:path';

interface Options {
  check?: boolean;
}

export function registerFmt(program: Command, io: CliIO, setExit: (code: number) => void): void {
  program
    .command('fmt')
    .description(
      'Put the fixed keys of board files in canonical order (groups and signals keep their order; comments stay)',
    )
    .argument('[boards...]', 'board files (default: every *.pinmap.yaml below the current directory)')
    .option('--check', 'only report files that are not in canonical order (exit code 1)')
    .action((boards: string[], options: Options) => {
      if (boards.length === 0) {
        boards = findBoards(io.cwd);
        if (boards.length === 0) throw new CliError('No *.pinmap.yaml below the current directory.', 2);
      }
      let unordered = 0;
      for (const board of boards) {
        const path = resolve(io.cwd, board);
        const text = readText(path);
        if (text === undefined) throw new CliError(`Board file not found: ${board}`, 2);
        const shown = displayPath(io.cwd, path);
        if (options.check) {
          const findings = checkOrder(text);
          if (findings.length) unordered++;
          for (const f of findings) {
            io.stdout(
              `${shown}:${f.line}: ${f.path || '(top level)'}: keys in order ${f.expected.join(', ')}\n`,
            );
          }
          continue;
        }
        let fixed: string;
        try {
          fixed = formatOrder(text);
        } catch (e) {
          if (e instanceof FormatError) throw new CliError(`${shown}: ${e.message}`, 1);
          throw e;
        }
        if (fixed !== text) {
          writeText(path, fixed);
          io.stdout(`formatted ${shown}\n`);
          unordered++;
        }
      }
      if (options.check) {
        io.stdout(unordered ? `${unordered} file(s) not in canonical order; run pinmapr fmt\n` : 'OK\n');
        if (unordered) setExit(1);
      } else if (!unordered) io.stdout('already in canonical order\n');
    });
}
