import { Command, CommanderError } from 'commander';
import { CliError, type CliIO } from './io';
import { VERSION } from './version';
import { registerValidate } from './commands/validate';
import { registerPack } from './commands/pack';
import { registerSchema } from './commands/schema';
import { registerExport } from './commands/export';
import { registerGenerate } from './commands/generate';
import { registerMigrate } from './commands/migrate';
import { registerReport } from './commands/report';
import { registerFmt } from './commands/fmt';

/** Run the CLI and return the exit code. Never calls process.exit. */
export async function run(argv: string[], io: CliIO): Promise<number> {
  let exitCode = 0;
  const setExit = (code: number) => {
    exitCode = code;
  };
  const program = new Command('pinmapr')
    .description('Vendor-neutral pin planning for microcontroller boards')
    .version(VERSION, '-V, --version')
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr })
    .exitOverride()
    .showHelpAfterError(false);
  registerValidate(program, io, setExit);
  registerPack(program, io, setExit);
  registerSchema(program, io, setExit);
  registerExport(program, io, setExit);
  registerGenerate(program, io, setExit);
  registerMigrate(program, io, setExit);
  registerReport(program, io, setExit);
  registerFmt(program, io, setExit);
  for (const cmd of program.commands) {
    cmd.exitOverride();
    cmd.configureOutput({ writeOut: io.stdout, writeErr: io.stderr });
    for (const sub of cmd.commands) {
      sub.exitOverride();
      sub.configureOutput({ writeOut: io.stdout, writeErr: io.stderr });
    }
  }
  try {
    await program.parseAsync(argv, { from: 'user' });
    return exitCode;
  } catch (e) {
    if (e instanceof CommanderError) {
      if (
        e.code === 'commander.helpDisplayed' ||
        e.code === 'commander.version' ||
        e.code === 'commander.help'
      )
        return 0;
      return e.exitCode === 1 ? 2 : e.exitCode;
    }
    if (e instanceof CliError) {
      io.stderr(`pinmapr: ${e.message}\n`);
      return e.exitCode;
    }
    io.stderr(`pinmapr: internal error: ${(e as Error).stack ?? String(e)}\n`);
    return 3;
  }
}
