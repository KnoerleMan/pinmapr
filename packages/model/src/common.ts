import { Type, type Static } from '@sinclair/typebox';
import { LEVEL_VALUES, OUTPUT_VALUES, PULL_VALUES, SPEED_VALUES } from './values';

export const Pull = Type.Union(
  PULL_VALUES.map((v) => Type.Literal(v)),
  { description: 'Internal pull resistor.' },
);
export type Pull = Static<typeof Pull>;

export const Speed = Type.Union(
  SPEED_VALUES.map((v) => Type.Literal(v)),
  { description: 'Output slew rate / speed class.' },
);
export type Speed = Static<typeof Speed>;

export const OutputType = Type.Union(
  OUTPUT_VALUES.map((v) => Type.Literal(v)),
  { description: 'Output driver type.' },
);
export type OutputType = Static<typeof OutputType>;

export const level = (description = 'Logic level.') =>
  Type.Union(
    LEVEL_VALUES.map((v) => Type.Literal(v)),
    { description },
  );
export const Level = level();
export type Level = Static<typeof Level>;

export const Severity = Type.Union(
  [Type.Literal('error'), Type.Literal('warning'), Type.Literal('info'), Type.Literal('off')],
  { description: 'Diagnostic severity; `off` disables the rule.' },
);
export type Severity = Static<typeof Severity>;

/** Identifier of a validation rule, e.g. `pin-conflict`. */
export const RuleId = Type.String({ pattern: '^[a-z][a-z0-9]*(-[a-z0-9]+)*$' });

/** Kind of a signal in the mux model. */
export const SignalKind = Type.Union(
  [Type.Literal('af'), Type.Literal('analog'), Type.Literal('system'), Type.Literal('gpio')],
  {
    description:
      '`af`: selected through the alternate function mux (has an AF number). `analog`: additional analog function (ADC, DAC, COMP, OPAMP, VREFBUF). `system`: other dedicated function selected outside the AF mux (oscillator, debug default, wake-up, tamper, EXTI trigger, VBUS sensing). `gpio`: plain general purpose I/O.',
  },
);
export type SignalKind = Static<typeof SignalKind>;
