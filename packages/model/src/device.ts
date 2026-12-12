import { Type, type Static } from '@sinclair/typebox';
import { SignalKind } from './common';

export const DEVICE_SCHEMA_ID = 'pinmapr/device-1';

export const DeviceSignal = Type.Object(
  {
    name: Type.String({ minLength: 1, description: 'Vendor signal name, e.g. `USART1_TX` or `GPIO`.' }),
    kind: SignalKind,
    af: Type.Optional(
      Type.Integer({ minimum: 0, maximum: 15, description: 'Alternate function number (kind `af` only).' }),
    ),
    peripheral: Type.Optional(
      Type.String({ description: 'Peripheral instance this signal belongs to, e.g. `USART1`.' }),
    ),
    modes: Type.Optional(
      Type.Array(
        Type.Union([
          Type.Literal('input'),
          Type.Literal('output'),
          Type.Literal('analog'),
          Type.Literal('exti'),
          Type.Literal('eventout'),
        ]),
        { description: 'GPIO modes (kind `gpio` only).' },
      ),
    ),
  },
  { additionalProperties: false },
);
export type DeviceSignal = Static<typeof DeviceSignal>;

export const PinType = Type.Union(
  [
    Type.Literal('io'),
    Type.Literal('power'),
    Type.Literal('reset'),
    Type.Literal('boot'),
    Type.Literal('analog'),
    Type.Literal('nc'),
    Type.Literal('other'),
  ],
  { description: 'Electrical pin type.' },
);
export type PinType = Static<typeof PinType>;

export const PinTraits = Type.Object(
  {
    ioStructure: Type.Optional(
      Type.String({ description: 'I/O structure as in the datasheet, e.g. `FT_h`, `TT_a`.' }),
    ),
    fiveVoltTolerant: Type.Optional(Type.Boolean()),
    notes: Type.Optional(Type.Array(Type.String())),
  },
  { additionalProperties: false, description: 'Curated electrical traits (from reviewed patches).' },
);
export type PinTraits = Static<typeof PinTraits>;

export const DevicePin = Type.Object(
  {
    name: Type.String({ minLength: 1, description: 'Normalized pin name, e.g. `PC14`, `PC2_C`, `VDD`.' }),
    label: Type.Optional(
      Type.String({ description: 'Original vendor name if it differs, e.g. `PC14-OSC32_IN (OSC32_IN)`.' }),
    ),
    position: Type.String({
      minLength: 1,
      description: 'Package position: pin number or ball, e.g. `101`, `A3`.',
    }),
    type: PinType,
    port: Type.Optional(Type.String({ description: 'GPIO port letter, e.g. `A`.' })),
    index: Type.Optional(Type.Integer({ minimum: 0, description: 'Bit index within the port.' })),
    traits: Type.Optional(PinTraits),
    signals: Type.Array(DeviceSignal),
  },
  { additionalProperties: false },
);
export type DevicePin = Static<typeof DevicePin>;

export const PeripheralRules = Type.Object(
  {
    type: Type.String({ description: 'Peripheral type, e.g. `USART`, `SPI`, `I2C`.' }),
    requires: Type.Optional(
      Type.Array(Type.Array(Type.String(), { minItems: 1 }), {
        description:
          'Routing rule: every inner list names signal suffixes of which at least one must be assigned, e.g. `[["SCL"],["SDA"]]`.',
      }),
    ),
  },
  { additionalProperties: false },
);
export type PeripheralRules = Static<typeof PeripheralRules>;

export const Device = Type.Object(
  {
    schema: Type.Literal(DEVICE_SCHEMA_ID),
    part: Type.String({ minLength: 1 }),
    vendor: Type.String({ minLength: 1 }),
    family: Type.String(),
    line: Type.Optional(Type.String()),
    package: Type.String(),
    mux: Type.Object(
      {
        model: Type.Literal('stm32-af'),
        version: Type.Optional(Type.String({ description: 'Vendor GPIO IP version.' })),
      },
      { additionalProperties: false },
    ),
    source: Type.Object(
      {
        dataset: Type.String(),
        commit: Type.String(),
        files: Type.Array(Type.String()),
        license: Type.String(),
        patches: Type.Array(Type.String(), { description: 'Applied reviewed patches.' }),
      },
      { additionalProperties: false },
    ),
    pins: Type.Array(DevicePin),
    peripherals: Type.Record(Type.String(), PeripheralRules),
  },
  { additionalProperties: false, description: 'Normalized device data: one device + package.' },
);
export type Device = Static<typeof Device>;
