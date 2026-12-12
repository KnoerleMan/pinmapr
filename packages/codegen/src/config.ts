import { Value } from '@sinclair/typebox/value';
import { parse } from 'yaml';
import { Codegen, type Generator } from '@pinmapr/model';
import { BUILTIN_TEMPLATES } from './engine';

export class CodegenConfigError extends Error {}

export function parseCodegenConfig(text: string, file = 'pinmapr.codegen.yaml'): Codegen {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (e) {
    throw new CodegenConfigError(`${file}: ${(e as Error).message.split('\n')[0]}`);
  }
  const first = Value.Errors(Codegen, raw).First();
  if (first) throw new CodegenConfigError(`${file}: ${first.path || '/'}: ${first.message}`);
  const config = raw as Codegen;
  for (const [i, g] of config.generators.entries()) {
    if ((g.template === undefined) === (g.command === undefined)) {
      throw new CodegenConfigError(`${file}: generators[${i}] needs exactly one of template or command`);
    }
  }
  return config;
}

export const isBuiltin = (g: Generator) => g.template !== undefined && g.template in BUILTIN_TEMPLATES;
export const generatorName = (g: Generator) => g.name ?? g.output;
