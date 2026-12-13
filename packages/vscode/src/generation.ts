import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import * as vscode from 'vscode';
import type { Codegen, Generator } from '@pinmapr/model';
import {
  CodegenConfigError,
  generateAll,
  GenerateError,
  generatorName,
  parseCodegenConfig,
} from '@pinmapr/codegen';
import type { Analyzer } from './analysis';
import { findProjectRoot, readText, relativePath, writeText } from './files';

export interface CodegenProject {
  root: vscode.Uri;
  configUri: vscode.Uri;
  /** Directory of the config; generator paths are relative to it. */
  baseDir: vscode.Uri;
  config: Codegen;
  boardUri: vscode.Uri;
}

/** The codegen config of a board's project (`pinmapr.codegenConfig`, relative to the project root). */
/** The project has no code generation config yet (offer to create the default one). */
export class MissingCodegenConfig extends Error {
  constructor(
    readonly configUri: vscode.Uri,
    readonly board: vscode.Uri,
    shown: string,
  ) {
    super(`There is no ${shown} yet, so pinmapr does not know what to generate.`);
  }
}

export async function codegenProject(board: vscode.Uri): Promise<CodegenProject> {
  const root = await findProjectRoot(board);
  const setting = vscode.workspace
    .getConfiguration('pinmapr', board)
    .get<string>('codegenConfig', 'pinmapr.codegen.yaml');
  const configUri = vscode.Uri.joinPath(root, setting);
  const configText = await readText(configUri);
  if (configText === undefined)
    throw new MissingCodegenConfig(configUri, board, relativePath(root, configUri));
  let config: Codegen;
  try {
    config = parseCodegenConfig(configText, relativePath(root, configUri));
  } catch (e) {
    if (e instanceof CodegenConfigError) throw new Error(e.message, { cause: e });
    throw e;
  }
  const baseDir = vscode.Uri.joinPath(configUri, '..');
  return { root, configUri, baseDir, config, boardUri: vscode.Uri.joinPath(baseDir, config.board) };
}

export interface RenderedFile {
  generator: Generator;
  uri: vscode.Uri;
  content: string;
}

export interface Rendered {
  project: CodegenProject;
  files: RenderedFile[];
  /** Command generators that were not run. */
  skipped: Generator[];
}

/**
 * Render the generators of a project from the current (possibly unsaved) board text.
 * `runCommand(g)` decides per external generator whether its command runs.
 */
export async function render(
  analyzer: Analyzer,
  project: CodegenProject,
  runCommand: (g: Generator) => boolean,
): Promise<Rendered> {
  const { config, baseDir, boardUri } = project;
  const document = await vscode.workspace.openTextDocument(boardUri);
  const analysis = await analyzer.analyze(document);
  const errors = analysis.result.diagnostics.filter((d) => d.severity === 'error').length;
  if (errors)
    throw new Error(
      `${vscode.workspace.asRelativePath(boardUri)} has ${errors} error(s); nothing generated.`,
    );
  const templates = new Map<string, string>();
  for (const g of config.generators) {
    if (g.template === undefined) continue;
    const text = await readText(vscode.Uri.joinPath(baseDir, g.template));
    if (text !== undefined) templates.set(g.template, text);
  }
  const runnable = config.generators.filter((g) => g.command !== undefined && runCommand(g));
  const scratch = runnable.length ? mkdtempSync(join(tmpdir(), 'pinmapr-gen-')) : undefined;
  let count = 0;
  try {
    // Run the selected commands only: the others are rendered by a host without `runCommand`.
    const selected = new Set(runnable);
    const run = (generator: Generator, command: string, contextJson: string): string => {
      const contextPath = join(scratch!, 'context.json');
      writeFileSync(contextPath, contextJson);
      const target = join(scratch!, `${count++}-${basename(generator.output)}`);
      const cmd = command.replaceAll('{context}', `"${contextPath}"`).replaceAll('{output}', `"${target}"`);
      const r = spawnSync(cmd, { cwd: baseDir.fsPath, shell: true, encoding: 'utf8' });
      if (r.error) throw new GenerateError(`${generatorName(generator)}: ${r.error.message}`);
      if (r.status !== 0) {
        throw new GenerateError(
          `${generatorName(generator)}: command failed (exit ${r.status}):\n${r.stderr || r.stdout}`,
        );
      }
      try {
        return readFileSync(target, 'utf8');
      } catch {
        throw new GenerateError(`${generatorName(generator)}: the command did not write {output}.`);
      }
    };
    const input = {
      result: analysis.result,
      boardFile: basename(boardUri.path),
      boardText: analysis.text,
      deviceText: analysis.deviceText ?? '',
    };
    const withCommands = generateAll(
      { ...config, generators: config.generators.filter((g) => g.template !== undefined || selected.has(g)) },
      input,
      {
        readTemplate: (path) => templates.get(path),
        runCommand: run,
      },
    );
    const files = withCommands.files.map((f) => ({
      generator: f.generator,
      uri: vscode.Uri.joinPath(baseDir, f.output),
      content: f.content,
    }));
    const skipped = config.generators.filter((g) => g.command !== undefined && !selected.has(g));
    // Keep the configuration's order.
    files.sort((a, b) => config.generators.indexOf(a.generator) - config.generators.indexOf(b.generator));
    return { project, files, skipped };
  } catch (e) {
    if (e instanceof GenerateError) throw new Error(e.message, { cause: e });
    throw e;
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

export interface GenerateSummary {
  written: string[];
  unchanged: string[];
  skipped: string[];
}

/** Write the rendered files that differ from the files on disk. */
export async function generate(
  analyzer: Analyzer,
  board: vscode.Uri,
  runCommands = true,
): Promise<GenerateSummary> {
  const rendered = await render(analyzer, await codegenProject(board), () => runCommands);
  const summary: GenerateSummary = {
    written: [],
    unchanged: [],
    skipped: rendered.skipped.map((g) => g.output),
  };
  for (const f of rendered.files) {
    const shown = vscode.workspace.asRelativePath(f.uri);
    if ((await readText(f.uri)) === f.content) summary.unchanged.push(shown);
    else {
      await writeText(f.uri, f.content);
      summary.written.push(shown);
    }
  }
  return summary;
}
