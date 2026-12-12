import { stableStringify, type Codegen, type Generator } from '@pinmapr/model';
import { buildContext, ContextError, type ContextInput } from './context';
import { generatorName } from './config';
import { BUILTIN_TEMPLATES, createEngine, renderTemplate, TemplateError, templateHashInputs } from './engine';

/** File access and process execution, injected by the CLI and the VS Code extension. */
export interface GenerateHost {
  /** Content of a user template (path as written in the codegen config); undefined if missing. */
  readTemplate(path: string): string | undefined;
  /**
   * Run an external generator. `contextJson` is the context with `options`; the host writes it to a
   * file, substitutes `{context}` and `{output}` in `command`, runs it in the config's directory and
   * returns what the command wrote to `{output}`. Without this function, command generators are skipped.
   */
  runCommand?(generator: Generator, command: string, contextJson: string): string;
}

export class GenerateError extends Error {
  constructor(
    message: string,
    /** The configuration is wrong (as opposed to a failing template or command). */
    readonly usage = false,
  ) {
    super(message);
  }
}

export interface GeneratedOutput {
  generator: Generator;
  /** Output path as written in the config (relative to the config's directory). */
  output: string;
  content: string;
}

export interface GenerateResult {
  files: GeneratedOutput[];
  /** Command generators that were not run because the host cannot run commands. */
  skipped: Generator[];
}

const toLf = (text: string) => text.replace(/\r\n/g, '\n');

/** Templates a codegen config needs from the file system (everything that is not built-in). */
export const userTemplates = (config: Codegen): string[] =>
  config.generators.flatMap((g) =>
    g.template !== undefined && !(g.template in BUILTIN_TEMPLATES) ? [g.template] : [],
  );

/** Render every generator of `config`. The board must be free of errors. */
export function generateAll(
  config: Codegen,
  input: Omit<ContextInput, 'extraInputs'>,
  host: GenerateHost,
): GenerateResult {
  const contextFor = (extraInputs: Record<string, string>) => {
    try {
      return buildContext({ ...input, extraInputs });
    } catch (e) {
      if (e instanceof ContextError) throw new GenerateError(e.message);
      throw e;
    }
  };
  const engine = createEngine();
  const files: GeneratedOutput[] = [];
  const skipped: Generator[] = [];
  for (const generator of config.generators) {
    const options = generator.options ?? {};
    if (generator.template !== undefined) {
      const source = BUILTIN_TEMPLATES[generator.template] ?? host.readTemplate(generator.template);
      if (source === undefined) {
        throw new GenerateError(
          `${generatorName(generator)}: template '${generator.template}' is neither built-in (${Object.keys(BUILTIN_TEMPLATES).join(', ')}) nor a file.`,
          true,
        );
      }
      const context = contextFor(templateHashInputs(source, options));
      try {
        files.push({
          generator,
          output: generator.output,
          content: renderTemplate(source, context, options, engine),
        });
      } catch (e) {
        if (e instanceof TemplateError) throw new GenerateError(`${generatorName(generator)}: ${e.message}`);
        throw e;
      }
    } else if (host.runCommand) {
      const command = generator.command!;
      const context = contextFor({ command, options: stableStringify(options) });
      const content = host.runCommand(generator, command, stableStringify({ ...context, options }));
      files.push({ generator, output: generator.output, content: toLf(content) });
    } else {
      skipped.push(generator);
    }
  }
  return { files, skipped };
}
