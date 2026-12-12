import { Type, type Static } from '@sinclair/typebox';

export const Pull = Type.Union([Type.Literal('none'), Type.Literal('up'), Type.Literal('down')], {
  description: 'Internal pull resistor.',
});
export type Pull = Static<typeof Pull>;

export const Speed = Type.Union(
  [Type.Literal('low'), Type.Literal('medium'), Type.Literal('high'), Type.Literal('very-high')],
  { description: 'Output slew rate / speed class.' },
);
export type Speed = Static<typeof Speed>;

export const OutputType = Type.Union([Type.Literal('push-pull'), Type.Literal('open-drain')], {
  description: 'Output driver type.',
});
export type OutputType = Static<typeof OutputType>;

export const level = (description = 'Logic level.') =>
  Type.Union([Type.Literal('low'), Type.Literal('high')], { description });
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
