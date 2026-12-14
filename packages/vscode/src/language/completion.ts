import { RULES, type ValidationResult } from '@pinmapr/core';
import {
  Board,
  BOARD_SCHEMA_ID,
  BoardGroup,
  BoardSignal,
  Defaults,
  OutputType,
  Pull,
  Speed,
  Level,
} from '@pinmapr/model';
import { BoardInfo, functionDetail, TODO } from './board-info';
import { keyContext, type KeyContext } from './keys';
import { locate } from './locate';

export interface CompletionEntry {
  label: string;
  detail?: string;
  documentation?: string;
  /** Sort key; the editor shows entries in this order. */
  sortText: string;
  kind: 'pin' | 'function' | 'value' | 'peripheral' | 'property' | 'snippet';
  /** Range replaced by the entry. */
  start: number;
  end: number;
  /** Text to insert instead of the label; a VS Code snippet (`$1`, `${1:x}`) when `snippet` is set. */
  insertText?: string;
  snippet?: boolean;
  /** Open the completion list again after inserting (e.g. the values after `pull: `). */
  retrigger?: boolean;
}

const literals = (schema: { anyOf: { const: string }[] }) => schema.anyOf.map((s) => s.const);

const VALUES: Record<string, string[]> = {
  pull: literals(Pull as never),
  speed: literals(Speed as never),
  output: literals(OutputType as never),
  init: literals(Level as never),
  fiveVolt: ['true', 'false'],
};

const pad = (n: number) => String(n).padStart(5, '0');

export function completions(
  text: string,
  offset: number,
  result: ValidationResult,
  /** Character that triggered the completion (typing), if any. */
  trigger?: string,
): CompletionEntry[] {
  const keys = keyContext(text, offset);
  if (keys) {
    // A typed space in block indentation is not a request for keys; after `{ ` or `, ` it is.
    if (trigger === ' ' && !keys.flow) return [];
    return keyCompletions(keys, result);
  }
  const at = locate(text, offset);
  if (!at) return [];
  const range = { start: at.start, end: at.end };
  const index = result.index;
  const info = new BoardInfo(result);

  if (at.kind in VALUES) {
    return VALUES[at.kind]!.map((v, i) => ({ label: v, kind: 'value', sortText: pad(i), ...range }));
  }
  if (!index) return [];

  if (at.kind === 'pin' || at.kind === 'reserved') {
    const current = info.signal(at.group, at.name);
    const fn = at.kind === 'pin' ? current?.function : undefined;
    const entries: CompletionEntry[] = index.device.pins
      .filter((p) => p.type === 'io' && index.gpio(p))
      .map((pin, i) => {
        const offers = fn ? info.offers(pin, fn) : true;
        const free = info.isFree(pin.name, current);
        const rank = (offers ? 0 : 2) + (free ? 0 : 1);
        const status = info.status(pin.name, current);
        const detail =
          fn && fn !== TODO
            ? `${offers ? `${fn} ${functionDetail(pin, fn)}`.trim() : `no ${fn}`} · ${status}`
            : status;
        return {
          label: pin.name,
          detail,
          documentation: `Position ${pin.position}`,
          sortText: `${rank}${pad(i)}`,
          kind: 'pin' as const,
          ...range,
        };
      });
    if (at.kind === 'pin')
      entries.push({ label: TODO, detail: 'open decision', sortText: '9', kind: 'value', ...range });
    return entries;
  }

  if (at.kind === 'function') {
    const current = info.signal(at.group, at.name);
    const pin = current?.pin;
    const names = pin ? index.functionsOf(pin) : index.allFunctions();
    const entries: CompletionEntry[] = names.map((fn, i) => {
      const where = info.pinsFor(fn, current);
      return {
        label: fn,
        detail: pin ? functionDetail(pin, fn) : `${where.free.length} free pin(s)`,
        documentation: pin ? undefined : `Pins: ${[...where.free, ...where.used].join(', ')}`,
        sortText: pad(i),
        kind: 'function' as const,
        ...range,
      };
    });
    entries.push({ label: TODO, detail: 'open decision', sortText: '9', kind: 'value', ...range });
    return entries;
  }

  if (at.kind === 'peripheral') {
    return Object.entries(index.device.peripherals ?? {})
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .map(([name, p], i) => ({
        label: name,
        detail: p.type,
        kind: 'peripheral' as const,
        sortText: pad(i),
        ...range,
      }));
  }
  return [];
}

// --- keys ------------------------------------------------------------------------------------------

const describe = (schema: unknown) => (schema as { description?: string }).description;

interface KeySpec {
  key: string;
  /** What follows the key: a value typed on the same line, or a nested mapping. */
  value: 'scalar' | 'choice' | 'map';
  documentation?: string;
  required?: boolean;
  /** Fixed text after `key: `. */
  fixed?: string;
}

const ROOT: KeySpec[] = [
  {
    key: 'schema',
    value: 'scalar',
    fixed: BOARD_SCHEMA_ID,
    required: true,
    documentation: 'Board file format.',
  },
  {
    key: 'board',
    value: 'map',
    required: true,
    documentation: 'Name, revision, designator and description.',
  },
  { key: 'device', value: 'map', required: true, documentation: 'Device part, data pack and integrity.' },
  { key: 'defaults', value: 'map', documentation: describe(Defaults) },
  { key: 'reserved', value: 'map', documentation: describe(Board.properties.reserved) },
  { key: 'groups', value: 'map', required: true, documentation: describe(Board.properties.groups) },
];
const BOARD: KeySpec[] = [
  { key: 'name', value: 'scalar', required: true, documentation: 'Board name.' },
  { key: 'revision', value: 'scalar', documentation: 'Hardware revision.' },
  {
    key: 'designator',
    value: 'scalar',
    documentation: describe(Board.properties.board.properties.designator),
  },
  { key: 'description', value: 'scalar' },
];
const DEVICE: KeySpec[] = [
  {
    key: 'part',
    value: 'scalar',
    required: true,
    documentation: describe(Board.properties.device.properties.part),
  },
  {
    key: 'pack',
    value: 'scalar',
    required: true,
    documentation: describe(Board.properties.device.properties.pack),
  },
  {
    key: 'integrity',
    value: 'scalar',
    documentation: describe(Board.properties.device.properties.integrity),
  },
];
const ELECTRICAL: KeySpec[] = [
  { key: 'pull', value: 'choice', documentation: 'Internal pull resistor: none, up, down.' },
  { key: 'speed', value: 'choice', documentation: 'Output slew rate: low, medium, high, very-high.' },
  { key: 'output', value: 'choice', documentation: 'Output driver: push-pull or open-drain.' },
];
const GROUP: KeySpec[] = [
  { key: 'peripheral', value: 'choice', documentation: describe(BoardGroup.properties.peripheral) },
  { key: 'note', value: 'scalar', documentation: 'Free text, shown in reports.' },
  { key: 'signals', value: 'map', required: true, documentation: describe(BoardGroup.properties.signals) },
];
const SIGNAL: KeySpec[] = [
  { key: 'pin', value: 'choice', required: true, documentation: describe(BoardSignal.properties.pin) },
  {
    key: 'function',
    value: 'choice',
    required: true,
    documentation: describe(BoardSignal.properties.function),
  },
  ...ELECTRICAL,
  { key: 'init', value: 'choice', documentation: describe(BoardSignal.properties.init) },
  { key: 'note', value: 'scalar', documentation: describe(BoardSignal.properties.note) },
  { key: 'fiveVolt', value: 'choice', documentation: describe(BoardSignal.properties.fiveVolt) },
  { key: 'ignore', value: 'map', documentation: describe(BoardSignal.properties.ignore) },
];

function specEntries(specs: KeySpec[], ctx: KeyContext, requiredHint?: Set<string>): CompletionEntry[] {
  const child = `\n${ctx.indent}  `;
  return specs
    .filter((s) => !ctx.siblings.has(s.key))
    .map((s, i) => {
      const required = s.required || requiredHint?.has(s.key);
      let insertText: string;
      let retrigger = false;
      if (s.fixed) insertText = `${s.key}: ${s.fixed}`;
      else if (s.value === 'map') {
        insertText = ctx.flow ? `${s.key}: { $1 }` : `${s.key}:${child}`;
        retrigger = true;
      } else {
        insertText = `${s.key}: `;
        retrigger = s.value === 'choice';
      }
      return {
        label: s.key,
        detail: required ? 'required' : undefined,
        documentation: s.documentation,
        sortText: `${required ? 0 : 1}${pad(i)}`,
        kind: 'property' as const,
        start: ctx.start,
        end: ctx.end,
        insertText,
        snippet: true,
        retrigger,
      };
    });
}

const toName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'n_$1') || 'signal';

/** New signals for a group: the unassigned functions of its peripheral (on a free pin), or a template. */
function signalEntries(ctx: KeyContext, group: string, result: ValidationResult): CompletionEntry[] {
  const range = { start: ctx.start, end: ctx.end };
  const entries: CompletionEntry[] = [
    {
      label: 'new signal',
      detail: 'name: { pin, function }',
      sortText: '2',
      kind: 'snippet',
      insertText: '${1:name}: { pin: ${2:TODO}, function: ${3:TODO} }',
      snippet: true,
      ...range,
    },
  ];
  const peripheral = result.loaded.board?.groups?.[group]?.peripheral;
  const index = result.index;
  if (!peripheral || !index) return entries;
  const info = new BoardInfo(result);
  const used = new Set(result.signals.map((s) => s.function));
  const functions = new Set<string>();
  for (const pin of index.device.pins)
    for (const s of pin.signals) if (s.peripheral === peripheral && !used.has(s.name)) functions.add(s.name);
  [...functions]
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .forEach((fn, i) => {
      const name = toName(fn.startsWith(`${peripheral}_`) ? fn.slice(peripheral.length + 1) : fn);
      if (ctx.siblings.has(name)) return;
      const pin = info.pinsFor(fn).free[0];
      entries.push({
        label: name,
        detail: `${fn} on ${pin ?? 'TODO (no free pin)'}`,
        documentation: `Adds ${group}.${name} with function ${fn}${pin ? ` on the free pin ${pin}` : ''}.`,
        sortText: `1${pad(i)}`,
        kind: 'snippet',
        insertText: `${name}: { pin: ${pin ?? 'TODO'}, function: ${fn} }`,
        ...range,
      });
    });
  return entries;
}

/** Keys that fit at the cursor (the mapping it is in), minus those already there. */
export function keyCompletions(ctx: KeyContext, result: ValidationResult): CompletionEntry[] {
  const p = ctx.path;
  const range = { start: ctx.start, end: ctx.end };
  if (p.length === 0) return specEntries(ROOT, ctx);
  if (p.length === 1 && p[0] === 'board') return specEntries(BOARD, ctx);
  if (p.length === 1 && p[0] === 'device') return specEntries(DEVICE, ctx);
  if (p.length === 1 && p[0] === 'defaults') return specEntries(ELECTRICAL, ctx);
  if (p.length === 1 && p[0] === 'reserved') {
    const index = result.index;
    if (!index) return [];
    const info = new BoardInfo(result);
    return index.device.pins
      .filter((pin) => pin.type === 'io' && !ctx.siblings.has(pin.name))
      .map((pin, i) => {
        const free = info.isFree(pin.name);
        return {
          label: pin.name,
          detail: info.status(pin.name),
          sortText: `${free ? 0 : 1}${pad(i)}`,
          kind: 'pin' as const,
          insertText: `${pin.name}: \${1:reason}`,
          snippet: true,
          ...range,
        };
      });
  }
  if (p.length === 1 && p[0] === 'groups') {
    return [
      {
        label: 'new group',
        detail: 'group with a peripheral and signals',
        sortText: '0',
        kind: 'snippet',
        insertText: ctx.flow
          ? '${1:name}: { signals: {} }'
          : `\${1:name}:\n${ctx.indent}  peripheral: \${2}\n${ctx.indent}  signals:\n${ctx.indent}    \${3:signal}: { pin: \${4:TODO}, function: \${5:TODO} }`,
        snippet: true,
        ...range,
      },
    ];
  }
  if (p.length === 2 && p[0] === 'groups') return specEntries(GROUP, ctx);
  if (p.length === 3 && p[0] === 'groups' && p[2] === 'signals') return signalEntries(ctx, p[1]!, result);
  if (p.length === 4 && p[0] === 'groups' && p[2] === 'signals') {
    const signal = new BoardInfo(result).signal(p[1], p[3]);
    // Outputs need an initial level (rule output-init-missing).
    const hint = signal?.function === 'GPIO_Output' ? new Set(['init']) : undefined;
    return specEntries(SIGNAL, ctx, hint);
  }
  if (p.length === 5 && p[0] === 'groups' && p[2] === 'signals' && p[4] === 'ignore') {
    return RULES.filter((r) => !r.fixed && !ctx.siblings.has(r.id)).map((r, i) => ({
      label: r.id,
      detail: r.severity,
      documentation: `${r.description} The value is the reason why it is fine here.`,
      sortText: pad(i),
      kind: 'property' as const,
      insertText: `${r.id}: \${1:reason}`,
      snippet: true,
      ...range,
    }));
  }
  return [];
}
