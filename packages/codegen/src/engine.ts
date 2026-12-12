import { Liquid } from 'liquidjs';
import { stableStringify, type Context } from '@pinmapr/model';
import cppHeader from '../templates/cpp-header.liquid';
import cDefines from '../templates/c-defines.liquid';
import markdownPinout from '../templates/markdown-pinout.liquid';

/** Built-in templates by name. */
export const BUILTIN_TEMPLATES: Record<string, string> = {
  'cpp-header': cppHeader,
  'c-defines': cDefines,
  'markdown-pinout': markdownPinout,
};

export class TemplateError extends Error {}

const words = (value: unknown): string[] =>
  String(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);

export const filters = {
  /** `debug_uart.tx` → `DebugUartTx`, `very-high` → `VeryHigh` */
  pascal: (v: unknown) =>
    words(v)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(''),
  /** `DebugUart.tx` → `debug_uart_tx` */
  snake: (v: unknown) =>
    words(v)
      .map((w) => w.toLowerCase())
      .join('_'),
  upper: (v: unknown) => String(v).toUpperCase(),
  /** `9 | hex: 2` → `0x09` */
  hex: (v: unknown, width: unknown = 0) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0)
      throw new TemplateError(`hex: ${String(v)} is not a non-negative integer`);
    return `0x${n.toString(16).toUpperCase().padStart(Number(width), '0')}`;
  },
  /** `name | pad: 20` (left aligned) or `name | pad: 20, "right"` */
  pad: (v: unknown, width: unknown, align: unknown = 'left') =>
    align === 'right' ? String(v).padStart(Number(width)) : String(v).padEnd(Number(width)),
};

export function createEngine(): Liquid {
  const engine = new Liquid({
    strictVariables: true,
    strictFilters: true,
    ownPropertyOnly: true,
  });
  for (const [name, fn] of Object.entries(filters))
    engine.registerFilter(name, fn as (...args: unknown[]) => unknown);
  return engine;
}

/** Option defaults declared in a template: `pinmapr-options: {...}` inside the leading comment. */
export function templateDefaults(source: string): Record<string, unknown> {
  const marker = /pinmapr-options:\s*/.exec(source);
  if (!marker) return {};
  const start = marker.index + marker[0].length;
  // Find the matching closing brace (strings may contain braces).
  let depth = 0;
  let inString = false;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(source.slice(start, i + 1)) as Record<string, unknown>;
      } catch {
        break;
      }
    }
    if (depth === 0) break;
  }
  throw new TemplateError('pinmapr-options must be followed by a JSON object');
}

/** Effective options: template defaults overridden by the user's options. */
export const effectiveOptions = (source: string, options: Record<string, unknown> = {}) => ({
  ...templateDefaults(source),
  ...options,
});

/** Extra hash inputs of a template generator, shared by the CLI and the editor preview. */
export const templateHashInputs = (source: string, options: Record<string, unknown> = {}) => ({
  template: source,
  options: stableStringify(effectiveOptions(source, options)),
});

/** Render a template. Output uses LF and ends with exactly one newline. */
export function renderTemplate(
  source: string,
  context: Context,
  options: Record<string, unknown> = {},
  engine: Liquid = createEngine(),
): string {
  let out: string;
  try {
    out = engine.parseAndRenderSync(source, {
      ...context,
      options: effectiveOptions(source, options),
    }) as string;
  } catch (e) {
    throw new TemplateError((e as Error).message);
  }
  return out.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s*$/, '') + '\n';
}
