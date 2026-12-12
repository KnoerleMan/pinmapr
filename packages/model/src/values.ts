/** Allowed values of the electrical signal properties. Plain constants (no TypeBox), safe for the webview. */
export const PULL_VALUES = ['none', 'up', 'down'] as const;
export const SPEED_VALUES = ['low', 'medium', 'high', 'very-high'] as const;
export const OUTPUT_VALUES = ['push-pull', 'open-drain'] as const;
export const LEVEL_VALUES = ['low', 'high'] as const;
export const GPIO_FUNCTION_NAMES = ['GPIO_Input', 'GPIO_Output', 'GPIO_Analog', 'GPIO_EXTI'] as const;
export const TODO_VALUE = 'TODO';
/** Version of the host ↔ webview message protocol (`protocol.ts`). */
export const PROTOCOL_VERSION = 1;
