import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Level, OutputType, Pull, SignalKind, Speed } from './common';
import { PinType } from './device';

export const CONTEXT_SCHEMA_ID = 'pinmapr-context/1';

const Nullable = <T extends TSchema>(schema: T, description: string) =>
  Type.Union([schema, Type.Null()], { description });

export const SignalMode = Type.Union(
  [
    Type.Literal('alternate'),
    Type.Literal('output'),
    Type.Literal('input'),
    Type.Literal('analog'),
    Type.Literal('exti'),
    Type.Literal('system'),
    Type.Literal('unresolved'),
  ],
  {
    description:
      'How the pin is configured: `alternate` (AF mux), `output`/`input`/`exti` (GPIO), `analog` (GPIO analog or additional analog function), `system` (dedicated function), `unresolved` (validation errors, e.g. a `TODO`).',
  },
);
export type SignalMode = Static<typeof SignalMode>;

export const ContextSignal = Type.Object(
  {
    id: Type.String({ description: 'Qualified name `<group>.<name>`, unique in the board.' }),
    name: Type.String({ description: 'Logical signal name as in the board file.' }),
    group: Type.String({ description: 'Logical group name as in the board file.' }),
    pin: Type.String({ description: 'Pin name, e.g. `PA9`.' }),
    port: Nullable(Type.String(), 'GPIO port letter, e.g. `A`; null if the pin is not a GPIO.'),
    index: Nullable(Type.Integer(), 'Bit index within the port; null if the pin is not a GPIO.'),
    position: Nullable(Type.String(), 'Package position (pin number or ball); null if the pin is unknown.'),
    function: Type.String({ description: 'Function as in the board file, e.g. `USART1_TX`, `GPIO_Output`.' }),
    kind: Nullable(SignalKind, 'Signal kind from the device file; null if unresolved.'),
    mode: SignalMode,
    af: Nullable(Type.Integer(), 'Alternate function number; null unless `mode` is `alternate`.'),
    peripheral: Nullable(Type.String(), 'Peripheral instance, e.g. `USART1`; null for GPIO.'),
    pull: Pull,
    speed: Speed,
    output: OutputType,
    init: Nullable(Level, 'Initial level for outputs; null otherwise.'),
    note: Nullable(Type.String(), 'Note from the board file.'),
  },
  { additionalProperties: false },
);
export type ContextSignal = Static<typeof ContextSignal>;

export const ContextGroup = Type.Object(
  {
    name: Type.String({ description: 'Logical group name.' }),
    peripheral: Nullable(Type.String(), 'Declared peripheral instance.'),
    note: Nullable(Type.String(), 'Note from the board file.'),
    signals: Type.Array(ContextSignal, { description: 'Signals of the group in board file order.' }),
  },
  { additionalProperties: false },
);
export type ContextGroup = Static<typeof ContextGroup>;

export const ContextPin = Type.Object(
  {
    name: Type.String({ description: 'Pin name, e.g. `PA9` or `VDD`.' }),
    position: Type.String({ description: 'Package position (pin number or ball).' }),
    type: PinType,
    port: Nullable(Type.String(), 'GPIO port letter.'),
    index: Nullable(Type.Integer(), 'Bit index within the port.'),
    signal: Nullable(Type.String(), 'Id of the signal assigned to this pin.'),
    reserved: Nullable(Type.String(), 'Reason if the pin is reserved.'),
  },
  { additionalProperties: false },
);
export type ContextPin = Static<typeof ContextPin>;

export const Context = Type.Object(
  {
    schema: Type.Literal(CONTEXT_SCHEMA_ID, { description: 'Context format identifier.' }),
    hash: Type.String({
      description:
        'sha256 over all generator inputs (board, device, template); written into generated headers.',
    }),
    board: Type.Object(
      {
        name: Type.String({ description: 'Board name (`board.name`).' }),
        revision: Nullable(Type.String(), 'Board revision.'),
        designator: Nullable(Type.String(), 'Schematic designator of the MCU.'),
        description: Nullable(Type.String(), 'Board description.'),
        file: Type.String({ description: 'Board file name (without directory).' }),
      },
      { additionalProperties: false, description: 'Board metadata from the board file.' },
    ),
    device: Type.Object(
      {
        part: Type.String({ description: 'Device part number, e.g. `STM32H743ZITx`.' }),
        package: Type.String({ description: 'Package, e.g. `LQFP144`.' }),
        vendor: Type.String({ description: 'Vendor id, e.g. `st`.' }),
        family: Type.String({ description: 'Device family, e.g. `STM32H7`.' }),
        pack: Type.String({
          description: 'Data pack and version from the board file, e.g. `stm32h7@2026.12.0`.',
        }),
      },
      { additionalProperties: false, description: 'The device the board uses.' },
    ),
    groups: Type.Array(ContextGroup, { description: 'Groups in board file order.' }),
    signals: Type.Array(ContextSignal, { description: 'All signals in board file order.' }),
    pins: Type.Array(ContextPin, { description: 'All package pins in device file order.' }),
    reserved: Type.Array(
      Type.Object(
        {
          pin: Type.String({ description: 'Reserved pin.' }),
          reason: Type.String({ description: 'Why the pin is reserved.' }),
        },
        { additionalProperties: false },
      ),
      { description: 'Reserved pins in board file order.' },
    ),
  },
  { additionalProperties: false, description: 'Generator context `pinmapr-context/1`.' },
);
export type Context = Static<typeof Context>;
