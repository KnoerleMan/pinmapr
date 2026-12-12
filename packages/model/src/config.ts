import { Type, type Static } from '@sinclair/typebox';
import { RuleId, Severity } from './common';

export const CONFIG_SCHEMA_ID = 'pinmapr/config-1';
export const CODEGEN_SCHEMA_ID = 'pinmapr/codegen-1';

export const Config = Type.Object(
  {
    schema: Type.Optional(Type.Literal(CONFIG_SCHEMA_ID)),
    rules: Type.Optional(Type.Record(RuleId, Severity, { description: 'Severity override per rule id.' })),
    naming: Type.Optional(
      Type.Object(
        {
          group: Type.Optional(Type.String({ description: 'Regular expression for group names.' })),
          signal: Type.Optional(Type.String({ description: 'Regular expression for signal names.' })),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false, description: 'Project configuration `pinmapr.config.yaml`.' },
);
export type Config = Static<typeof Config>;

export const Generator = Type.Object(
  {
    name: Type.Optional(Type.String({ description: 'Display name; defaults to the output path.' })),
    template: Type.Optional(
      Type.String({
        description: 'Built-in template name (e.g. `cpp-header`) or path to a Liquid template file.',
      }),
    ),
    command: Type.Optional(
      Type.String({
        description:
          'External generator command. `{context}` is replaced by the path of a JSON context file, `{output}` by the output path.',
      }),
    ),
    output: Type.String({ minLength: 1, description: 'Output path, relative to the codegen file.' }),
    options: Type.Optional(
      Type.Record(Type.String(), Type.Unknown(), {
        description: 'Free options passed to templates as `options`.',
      }),
    ),
  },
  { additionalProperties: false },
);
export type Generator = Static<typeof Generator>;

export const Codegen = Type.Object(
  {
    schema: Type.Optional(Type.Literal(CODEGEN_SCHEMA_ID)),
    board: Type.String({ minLength: 1, description: 'Board file, relative to the codegen file.' }),
    generators: Type.Array(Generator, { minItems: 1 }),
  },
  { additionalProperties: false, description: 'Code generation configuration `pinmapr.codegen.yaml`.' },
);
export type Codegen = Static<typeof Codegen>;
