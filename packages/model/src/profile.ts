import { Type, type Static } from '@sinclair/typebox';

export const CSV_PROFILE_SCHEMA_ID = 'pinmapr/csv-profile-1';

/** Board fields a CSV column can be mapped to. */
export const CSV_FIELDS = [
  'pin',
  'group',
  'signal',
  'function',
  'pull',
  'speed',
  'output',
  'init',
  'note',
] as const;
export type CsvField = (typeof CSV_FIELDS)[number];

const fieldMap = <T extends Parameters<typeof Type.Optional>[0]>(value: T, description: string) =>
  Type.Optional(
    Type.Object(Object.fromEntries(CSV_FIELDS.map((f) => [f, Type.Optional(value)])), {
      additionalProperties: false,
      description,
    }),
  );

export const CsvProfile = Type.Object(
  {
    schema: Type.Optional(Type.Literal(CSV_PROFILE_SCHEMA_ID)),
    delimiter: Type.String({ minLength: 1, maxLength: 1, description: 'Cell delimiter, e.g. `;`.' }),
    encoding: Type.Union([Type.Literal('utf-8'), Type.Literal('windows-1252')], {
      description: 'Text encoding of the file.',
    }),
    headerRow: Type.Integer({ minimum: 1, description: '1-based row number of the header row.' }),
    columns: Type.Object(
      Object.fromEntries(
        [...CSV_FIELDS].map((f) => [
          f,
          f === 'pin'
            ? Type.String({ description: 'Header text or column letter.' })
            : Type.Optional(Type.String({ description: 'Header text or column letter.' })),
        ]),
      ),
      {
        additionalProperties: false,
        description: 'Board field → CSV column (header text or letter such as `C`).',
      },
    ),
    transforms: fieldMap(
      Type.Array(
        Type.Object({ pattern: Type.String(), replace: Type.String() }, { additionalProperties: false }),
      ),
      'Regular expression replacements per field, applied in order (JavaScript syntax, `$1` for groups).',
    ),
    values: fieldMap(
      Type.Record(Type.String(), Type.String()),
      'Value maps per field, applied after the transforms (exact match, e.g. `"1": high`).',
    ),
    filters: Type.Optional(
      Type.Array(
        Type.Object(
          {
            field: Type.Union(CSV_FIELDS.map((f) => Type.Literal(f))),
            include: Type.Optional(Type.String({ description: 'Keep only rows whose value matches.' })),
            exclude: Type.Optional(Type.String({ description: 'Skip rows whose value matches.' })),
          },
          { additionalProperties: false },
        ),
        { description: 'Row filters on transformed values. Skipped rows are listed in the import report.' },
      ),
    ),
    defaults: fieldMap(Type.String(), 'Values for empty cells.'),
  },
  { additionalProperties: false, description: 'Mapping profile for `pinmapr import csv`.' },
);
export type CsvProfile = Static<typeof CsvProfile>;
