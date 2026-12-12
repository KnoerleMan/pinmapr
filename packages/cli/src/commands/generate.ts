import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Command } from 'commander';
import { stableStringify, type Context, type Generator } from '@pinmapr/model';
import {
  BUILTIN_TEMPLATES,
  buildContext,
  CodegenConfigError,
  ContextError,
  createEngine,
  generatorName,
  parseCodegenConfig,
  renderTemplate,
  TemplateError,
  templateHashInputs,
} from '@pinmapr/codegen';
import { CliError, displayPath, readText, toLf, writeText, type CliIO } from '../io';
import { loadProject, type Project } from '../project';
import { formatText } from '../format';

export const CODEGEN_FILE = 'pinmapr.codegen.yaml';

interface GenerateOptions {
  config?: string;
  check?: boolean;
  root?: string;
}

export interface GeneratedFile {
  generator: Generator;
  path: string;
  content: string;
}

const quote = (path: string) => `"${path}"`;

function contextFor(project: Project, extra: Record<string, string>): Context {
  try {
    return buildContext({
      result: project.result,
      boardFile: basename(project.boardPath),
      boardText: project.boardText,
      deviceText: project.deviceText ?? '',
      extraInputs: extra,
    });
  } catch (e) {
    if (e instanceof ContextError) throw new CliError(e.message);
    throw e;
  }
}

/** Run every generator and return the generated content (nothing is written). */
export function runGenerators(io: CliIO, configPath: string, options: GenerateOptions): GeneratedFile[] {
  const configText = readText(configPath);
  if (configText === undefined) throw new CliError(`${displayPath(io.cwd, configPath)} not found.`, 2);
  let config;
  try {
    config = parseCodegenConfig(configText, displayPath(io.cwd, configPath));
  } catch (e) {
    if (e instanceof CodegenConfigError) throw new CliError(e.message, 2);
    throw e;
  }
  const baseDir = dirname(configPath);
  const project = loadProject(io, resolve(baseDir, config.board), { root: options.root });
  if (project.result.diagnostics.some((d) => d.severity === 'error')) {
    io.stderr(
      formatText([{ file: project.boardFile, diagnostics: project.result.diagnostics, suppressed: 0 }]),
    );
    throw new CliError(`${project.boardFile} has errors; nothing generated.`);
  }
  const engine = createEngine();
  const files: GeneratedFile[] = [];
  const scratch = mkdtempSync(join(tmpdir(), 'pinmapr-gen-'));
  try {
    for (const generator of config.generators) {
      const path = resolve(baseDir, generator.output);
      const userOptions = generator.options ?? {};
      if (generator.template !== undefined) {
        const builtin = BUILTIN_TEMPLATES[generator.template];
        const source = builtin ?? readText(resolve(baseDir, generator.template));
        if (source === undefined) {
          throw new CliError(
            `${generatorName(generator)}: template '${generator.template}' is neither built-in (${Object.keys(BUILTIN_TEMPLATES).join(', ')}) nor a file.`,
            2,
          );
        }
        const context = contextFor(project, templateHashInputs(source, userOptions));
        try {
          files.push({ generator, path, content: renderTemplate(source, context, userOptions, engine) });
        } catch (e) {
          if (e instanceof TemplateError) throw new CliError(`${generatorName(generator)}: ${e.message}`);
          throw e;
        }
      } else {
        const command = generator.command!;
        const context = contextFor(project, { command, options: stableStringify(userOptions) });
        const contextPath = join(scratch, 'context.json');
        writeText(contextPath, stableStringify({ ...context, options: userOptions }));
        // Commands always write into a scratch file; `generate` then compares or copies it.
        const target = join(scratch, `${files.length}-${basename(path)}`);
        const cmd = command.replaceAll('{context}', quote(contextPath)).replaceAll('{output}', quote(target));
        const r = spawnSync(cmd, {
          cwd: baseDir,
          shell: true,
          encoding: 'utf8',
          env: io.env as NodeJS.ProcessEnv,
        });
        if (r.error) throw new CliError(`${generatorName(generator)}: ${r.error.message}`);
        if (r.status !== 0) {
          throw new CliError(
            `${generatorName(generator)}: command failed (exit ${r.status}):\n${r.stderr || r.stdout}`,
          );
        }
        const content = readText(target);
        if (content === undefined) {
          throw new CliError(`${generatorName(generator)}: the command did not write {output}.`);
        }
        files.push({ generator, path, content: toLf(content) });
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return files;
}

export function registerGenerate(program: Command, io: CliIO, setExit: (code: number) => void): void {
  program
    .command('generate')
    .description(`Run the generators from ${CODEGEN_FILE}`)
    .option('-c, --config <file>', `codegen configuration (default: ./${CODEGEN_FILE})`)
    .option('--check', 'do not write; fail if any generated file is missing or out of date')
    .option('--root <dir>', 'project root')
    .action((options: GenerateOptions) => {
      const configPath = resolve(io.cwd, options.config ?? CODEGEN_FILE);
      const files = runGenerators(io, configPath, options);
      let stale = 0;
      for (const f of files) {
        const shown = displayPath(io.cwd, f.path);
        const existing = readText(f.path);
        const same = existing !== undefined && toLf(existing) === f.content;
        if (options.check) {
          if (!same) stale++;
          io.stdout(
            `${same ? 'up to date ' : existing === undefined ? 'MISSING    ' : 'OUT OF DATE'} ${shown}\n`,
          );
        } else if (same && existing === f.content) {
          io.stdout(`unchanged ${shown}\n`);
        } else {
          writeText(f.path, f.content);
          io.stdout(`wrote     ${shown}\n`);
        }
      }
      if (options.check && stale)
        io.stdout(`${stale} generated file(s) out of date. Run \`pinmapr generate\`.\n`);
      setExit(options.check && stale ? 1 : 0);
    });

  const codegen = program.command('codegen').description('Code generation helpers');
  codegen
    .command('eject')
    .description('Copy a built-in template into your repository so you can customize it')
    .argument('<template>', `built-in template: ${Object.keys(BUILTIN_TEMPLATES).join(', ')}`)
    .option('-o, --output <file>', 'output file (default: templates/<template>.liquid)')
    .option('--force', 'overwrite an existing file')
    .action((template: string, options: { output?: string; force?: boolean }) => {
      const source = BUILTIN_TEMPLATES[template];
      if (source === undefined) {
        throw new CliError(
          `Unknown template '${template}'. Built-in: ${Object.keys(BUILTIN_TEMPLATES).join(', ')}.`,
          2,
        );
      }
      const out = resolve(io.cwd, options.output ?? join('templates', `${template}.liquid`));
      if (existsSync(out) && !options.force) {
        throw new CliError(`${displayPath(io.cwd, out)} exists; use --force to overwrite.`);
      }
      writeText(out, source);
      io.stdout(`wrote ${displayPath(io.cwd, out)}\n`);
      io.stdout(`Use it in ${CODEGEN_FILE}:  template: ${displayPath(io.cwd, out)}\n`);
      setExit(0);
    });
}
