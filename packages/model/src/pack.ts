import { Type, type Static } from '@sinclair/typebox';

export const PACK_SCHEMA_ID = 'pinmapr/pack-1';

export const PackDevice = Type.Object(
  {
    part: Type.String(),
    package: Type.String(),
    file: Type.String({ description: 'Path of the device file relative to `pack.yaml`.' }),
    sha256: Type.String({ pattern: '^[0-9a-f]{64}$' }),
  },
  { additionalProperties: false },
);
export type PackDevice = Static<typeof PackDevice>;

export const Pack = Type.Object(
  {
    schema: Type.Literal(PACK_SCHEMA_ID),
    name: Type.String({ pattern: '^[a-z0-9][a-z0-9-]*$' }),
    version: Type.String({ pattern: '^\\d{4}\\.\\d{2}\\.\\d+$', description: '`YYYY.MM.patch`.' }),
    vendor: Type.String(),
    source: Type.Object(
      { dataset: Type.String(), url: Type.String(), commit: Type.String() },
      { additionalProperties: false },
    ),
    license: Type.String({ description: 'SPDX identifier of the source data license.' }),
    notice: Type.String({ description: 'Copyright notice and license text of the source data.' }),
    devices: Type.Array(PackDevice),
  },
  { additionalProperties: false, description: 'Data pack manifest `pack.yaml`.' },
);
export type Pack = Static<typeof Pack>;
