import type { TSchema } from '@sinclair/typebox';
import { Board } from './board';
import { Codegen, Config } from './config';
import { Context } from './context';
import { Device } from './device';
import { Pack } from './pack';
import { CsvProfile } from './profile';

export * from './common';
export * from './board';
export * from './device';
export * from './context';
export * from './config';
export * from './json';
export * from './pack';
export * from './profile';

/** Public contracts, written to `contracts/<name>.schema.json`. */
export const contracts: Record<string, TSchema> = {
  'board-1': Board,
  'device-1': Device,
  'context-1': Context,
  'config-1': Config,
  'codegen-1': Codegen,
  'pack-1': Pack,
  'csv-profile-1': CsvProfile,
};

/** Turn a TypeBox schema into a standalone JSON Schema document. */
export function toJsonSchema(name: string, schema: TSchema): Record<string, unknown> {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: `urn:pinmapr:schema:${name}`,
    title: `pinmapr ${name}`,
    ...JSON.parse(JSON.stringify(schema)),
  };
}
export * from './protocol';
export * from './values';
