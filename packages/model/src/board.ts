import { Type, type Static } from '@sinclair/typebox';
import { level, OutputType, Pull, RuleId, Speed } from './common';

export const BOARD_SCHEMA_ID = 'pinmapr/board-1';

/** Functions that use a pin as plain GPIO. Everything else is a vendor signal name such as `USART1_TX`. */
export const GPIO_FUNCTIONS = ['GPIO_Input', 'GPIO_Output', 'GPIO_Analog', 'GPIO_EXTI'] as const;
export type GpioFunction = (typeof GPIO_FUNCTIONS)[number];

/** Placeholder for values that still need a decision (e.g. created by `import csv`). */
export const TODO = 'TODO';

export const LogicalName = Type.String({
  pattern: '^[A-Za-z][A-Za-z0-9_]*$',
  description: 'Logical name: letters, digits and underscores, starting with a letter.',
});

export const Ignore = Type.Record(RuleId, Type.String({ minLength: 1 }), {
  description: 'Suppress a rule for this signal. Key: rule id, value: the reason (required).',
});

export const BoardSignal = Type.Object(
  {
    pin: Type.String({
      minLength: 1,
      description: 'Pin name as in the device file, e.g. `PA9`. `TODO` marks an open decision.',
    }),
    function: Type.String({
      minLength: 1,
      description:
        'Vendor signal (e.g. `USART1_TX`, `ADC1_INP3`) or one of `GPIO_Input`, `GPIO_Output`, `GPIO_Analog`, `GPIO_EXTI`. `TODO` marks an open decision.',
    }),
    pull: Type.Optional(Pull),
    speed: Type.Optional(Speed),
    output: Type.Optional(OutputType),
    init: Type.Optional(level('Initial output level. Required for `GPIO_Output`.')),
    fiveVolt: Type.Optional(
      Type.Boolean({
        description:
          'The signal is connected to a 5 V level. Enables the `not-5v-tolerant` rule for its pin.',
      }),
    ),
    note: Type.Optional(Type.String({ description: 'Free text, shown in reports and generated code.' })),
    ignore: Type.Optional(Ignore),
  },
  { additionalProperties: false, description: 'One logical signal and its pin.' },
);
export type BoardSignal = Static<typeof BoardSignal>;

export const BoardGroup = Type.Object(
  {
    peripheral: Type.Optional(
      Type.String({
        minLength: 1,
        description:
          'Peripheral instance (e.g. `USART1`). Enables the `peripheral-split` and `peripheral-incomplete` rules.',
      }),
    ),
    note: Type.Optional(Type.String()),
    signals: Type.Record(LogicalName, BoardSignal, {
      additionalProperties: false,
      description: 'Signals of this group by logical name.',
    }),
  },
  { additionalProperties: false },
);
export type BoardGroup = Static<typeof BoardGroup>;

export const Defaults = Type.Object(
  {
    pull: Type.Optional(Pull),
    speed: Type.Optional(Speed),
    output: Type.Optional(OutputType),
  },
  {
    additionalProperties: false,
    description: 'Electrical settings applied to every signal unless overridden.',
  },
);
export type Defaults = Static<typeof Defaults>;

export const Board = Type.Object(
  {
    schema: Type.Literal(BOARD_SCHEMA_ID),
    board: Type.Object(
      {
        name: Type.String({ minLength: 1 }),
        revision: Type.Optional(Type.String()),
        designator: Type.Optional(
          Type.String({ description: 'Schematic reference designator of the MCU, e.g. `U1`.' }),
        ),
        description: Type.Optional(Type.String()),
      },
      { additionalProperties: false },
    ),
    device: Type.Object(
      {
        part: Type.String({ minLength: 1, description: 'Device part number, e.g. `STM32H743ZITx`.' }),
        pack: Type.String({
          pattern: '^[a-z0-9][a-z0-9-]*@\\d{4}\\.\\d{2}\\.\\d+$',
          description: 'Data pack and version, e.g. `stm32h7@2026.12.0`.',
        }),
        integrity: Type.Optional(
          Type.String({
            pattern: '^sha256:[0-9a-f]{64}$',
            description: 'sha256 of the vendored device file (`.pinmapr/devices/<part>.json`).',
          }),
        ),
      },
      { additionalProperties: false },
    ),
    defaults: Type.Optional(Defaults),
    reserved: Type.Optional(
      Type.Record(Type.String({ minLength: 1 }), Type.String({ minLength: 1 }), {
        description: 'Pins that must not be used. Key: pin, value: reason.',
      }),
    ),
    groups: Type.Record(LogicalName, BoardGroup, {
      additionalProperties: false,
      description: 'Signal groups by logical name.',
    }),
  },
  { additionalProperties: false, description: 'pinmapr board file (`*.pinmap.yaml`).' },
);
export type Board = Static<typeof Board>;
