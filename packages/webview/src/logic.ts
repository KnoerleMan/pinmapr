// Pure view logic of the board editor (no DOM, no Svelte): unit-tested with Vitest.
import type { BoardState, DevicePinView, DeviceView, EditOperation, SignalView } from '@pinmapr/model';
import { GPIO_FUNCTION_NAMES, TODO_VALUE } from '@pinmapr/model/values';

export type PinStatus =
  { kind: 'free' } | { kind: 'used'; by: string[] } | { kind: 'reserved'; reason: string };

export function pinStatus(state: BoardState, pin: string, except?: string): PinStatus {
  const by = state.groups
    .flatMap((g) => g.signals)
    .filter((s) => s.pin === pin && s.id !== except)
    .map((s) => s.id);
  if (by.length) return { kind: 'used', by };
  const reserved = state.reserved.find((r) => r.pin === pin);
  if (reserved) return { kind: 'reserved', reason: reserved.reason };
  return { kind: 'free' };
}

export const statusText = (s: PinStatus) =>
  s.kind === 'free' ? 'free' : s.kind === 'used' ? `used by ${s.by.join(', ')}` : `reserved: ${s.reason}`;

const isGpio = (fn: string) => (GPIO_FUNCTION_NAMES as readonly string[]).includes(fn);

/** How a function is selected on a pin: `AF7`, `analog`, `GPIO`. */
export function muxText(pin: DevicePinView, fn: string): string {
  if (isGpio(fn)) return 'GPIO';
  const s = pin.signals.find((x) => x.name === fn);
  if (!s) return '';
  return s.kind === 'af' ? `AF${s.af}` : s.kind;
}

export interface PinOption {
  pin: string;
  position: string;
  mux: string;
  status: PinStatus;
  free: boolean;
}

/** Pins offering `fn`, free ones first, then in package order. */
export function pinsOffering(
  device: DeviceView,
  state: BoardState,
  fn: string,
  except?: string,
): PinOption[] {
  const out: PinOption[] = [];
  for (const pin of device.pins) {
    if (pin.type !== 'io' || !pin.functions.includes(fn)) continue;
    const status = pinStatus(state, pin.name, except);
    out.push({
      pin: pin.name,
      position: pin.position,
      mux: muxText(pin, fn),
      status,
      free: status.kind === 'free',
    });
  }
  return out.sort((a, b) => Number(b.free) - Number(a.free));
}

/** Every function name of the device, GPIO modes first, then alphabetically. */
export function allFunctions(device: DeviceView): string[] {
  const names = new Set<string>();
  for (const pin of device.pins) for (const s of pin.signals) names.add(s.name);
  return [...GPIO_FUNCTION_NAMES, ...[...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))];
}

/** Functions whose name contains every whitespace-separated term of `query` (case-insensitive). */
export function searchFunctions(device: DeviceView, query: string, limit = 50): string[] {
  const terms = query.toUpperCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const exact = query.trim().toUpperCase();
  return allFunctions(device)
    .filter((fn) => terms.every((t) => fn.toUpperCase().includes(t)))
    .sort((a, b) => Number(b.toUpperCase() === exact) - Number(a.toUpperCase() === exact))
    .slice(0, limit);
}

/** Peripheral instance of a function (`USART2_TX` → `USART2`), if the device knows it. */
export function peripheralOf(device: DeviceView, fn: string): string | null {
  for (const pin of device.pins) {
    const s = pin.signals.find((x) => x.name === fn);
    if (s) return s.peripheral;
  }
  return null;
}

const toName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'n_$1') || 'signal';

/** Group and signal name for a new signal with function `fn` (unique in the board). */
export function suggestNames(
  device: DeviceView,
  state: BoardState,
  fn: string,
  intoGroup?: string,
): { group: string; name: string } {
  const peripheral = peripheralOf(device, fn);
  let group: string;
  let name: string;
  if (peripheral && fn.startsWith(`${peripheral}_`)) {
    group = state.groups.find((g) => g.peripheral === peripheral)?.name ?? toName(peripheral);
    name = toName(fn.slice(peripheral.length + 1));
  } else if (isGpio(fn)) {
    group = 'gpio';
    name =
      { GPIO_Input: 'input', GPIO_Output: 'output', GPIO_Analog: 'analog', GPIO_EXTI: 'irq' }[fn] ?? 'signal';
  } else {
    group = peripheral ? toName(peripheral) : 'misc';
    name = toName(fn);
  }
  if (intoGroup) group = intoGroup;
  const taken = new Set(state.groups.find((g) => g.name === group)?.signals.map((s) => s.name) ?? []);
  let unique = name;
  for (let i = 2; taken.has(unique); i++) unique = `${name}_${i}`;
  return { group, name: unique };
}

// --- table ---------------------------------------------------------------------------------------

export const COLUMNS = [
  'group',
  'name',
  'pin',
  'function',
  'af',
  'pull',
  'speed',
  'output',
  'init',
  'note',
] as const;
export type Column = (typeof COLUMNS)[number];

/** Built-in values of the electrical properties when neither the signal nor the board `defaults` set them. */
export const BUILTIN_DEFAULTS = { pull: 'none', speed: 'low', output: 'push-pull' } as const;

/** Whether an electrical property means anything for the signal's mode (as in the reports). */
export function applies(s: SignalView, c: Column): boolean {
  if (c === 'pull') return s.mode !== 'analog' && s.mode !== 'system';
  if (c === 'speed' || c === 'output')
    return s.mode === 'alternate' || s.mode === 'output' || s.mode === 'unresolved';
  return true;
}

export const cellText = (s: SignalView, c: Column): string => {
  if (!applies(s, c)) return '';
  const v = c === 'af' ? s.af : s[c];
  return v === null || v === undefined ? '' : String(v);
};

/** Signals of the board in file order, filtered by text (all terms must match some column). */
export function filterSignals(state: BoardState, query: string): SignalView[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = state.groups.flatMap((g) => g.signals);
  if (!terms.length) return rows;
  return rows.filter((s) => {
    const text = COLUMNS.map((c) => cellText(s, c))
      .join(' ')
      .toLowerCase();
    return terms.every((t) => text.includes(t));
  });
}

/** Natural sort by a column; stable, so equal values keep file order. */
export function sortSignals(rows: SignalView[], column: Column | null, descending: boolean): SignalView[] {
  if (!column) return rows;
  const factor = descending ? -1 : 1;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const c = cellText(a.row, column).localeCompare(cellText(b.row, column), 'en', { numeric: true });
      return c * factor || a.i - b.i;
    })
    .map((x) => x.row);
}

export function diagnosticsOf(state: BoardState, signal: string) {
  return state.diagnostics.filter((d) => d.signal === signal);
}

/** Diagnostics that do not belong to a signal (group or board level). */
export function boardDiagnostics(state: BoardState) {
  return state.diagnostics.filter((d) => d.signal === null);
}

export function worstSeverity(ds: { severity: string }[]): 'error' | 'warning' | 'info' | null {
  if (ds.some((d) => d.severity === 'error')) return 'error';
  if (ds.some((d) => d.severity === 'warning')) return 'warning';
  return ds.length ? 'info' : null;
}

/** Functions to offer for a signal on its pin (plus TODO and the current value if it is not valid). */
export function functionOptions(device: DeviceView, signal: SignalView): string[] {
  const pin = device.pins.find((p) => p.name === signal.pin);
  const list = pin ? [...pin.functions] : allFunctions(device);
  if (!list.includes(signal.function)) list.unshift(signal.function);
  if (!list.includes(TODO_VALUE)) list.push(TODO_VALUE);
  return list;
}

/** Pins to offer for a signal: those offering its function (free first), its current pin and TODO. */
export function pinChoices(
  device: DeviceView,
  state: BoardState,
  s: SignalView,
): { value: string; label: string }[] {
  const offering = s.function === TODO_VALUE ? [] : pinsOffering(device, state, s.function, s.id);
  const list = offering.map((o) => ({
    value: o.pin,
    label: `${o.pin} · ${o.mux} · ${statusText(o.status)}`,
  }));
  if (!offering.some((o) => o.pin === s.pin)) list.unshift({ value: s.pin, label: `${s.pin} (current)` });
  if (s.pin !== TODO_VALUE) list.push({ value: TODO_VALUE, label: 'TODO (open decision)' });
  return list;
}

export type EditableProperty = 'pin' | 'function' | 'pull' | 'speed' | 'output' | 'init' | 'note';

/**
 * Operations that set a property of `s` to the value picked in an editor; none if nothing changes.
 * For pull, speed and output `''` means "use the board default" (removes the explicit value).
 */
export function propertyEdits(s: SignalView, property: EditableProperty, value: string): EditOperation[] {
  const at = { group: s.group, name: s.name };
  if (property === 'pin') return value && value !== s.pin ? [{ op: 'moveSignal', ...at, pin: value }] : [];
  if (property === 'note') {
    const note = value.trim();
    return note === (s.note ?? '') ? [] : [{ op: 'setProperty', ...at, property, value: note || null }];
  }
  if (property === 'function') {
    if (!value || value === s.function) return [];
    const ops: EditOperation[] = [{ op: 'setProperty', ...at, property, value }];
    // Outputs need an initial level; start with the safe default the user can change.
    if (value === 'GPIO_Output' && s.init === null)
      ops.push({ op: 'setProperty', ...at, property: 'init', value: 'low' });
    return ops;
  }
  const next = value === '' ? null : value;
  const explicit = s.explicit.includes(property);
  if (next === null ? !explicit : explicit && next === s[property]) return [];
  return [{ op: 'setProperty', ...at, property, value: next }];
}

/** Whether the inspector offers an electrical property for the signal. */
export function editsProperty(s: SignalView, property: 'pull' | 'speed' | 'output' | 'init'): boolean {
  if (property === 'init') return s.function === 'GPIO_Output' || s.init !== null;
  return applies(s, property) || s.explicit.includes(property);
}

/** Functions of the peripheral of `fn` that a complete setup still needs (essential, not assigned). */
export function missingFunctions(
  device: DeviceView,
  state: BoardState,
  fn: string,
): { peripheral: string; functions: string[] } | null {
  const peripheral = peripheralOf(device, fn);
  if (!peripheral || !(peripheral in device.peripherals)) return null;
  const functions = peripheralFunctions(device, state, peripheral)
    .filter((f) => f.essential && !f.assigned && f.function !== fn)
    .map((f) => f.function);
  return functions.length ? { peripheral, functions } : null;
}

/** Peripheral instances a group may use: those of the type of the current peripheral, or all. */
export function peripheralOptions(device: DeviceView, current: string | null): string[] {
  const type = current ? device.peripherals[current] : undefined;
  return Object.keys(device.peripherals)
    .filter((p) => !type || device.peripherals[p] === type)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

// --- whole-peripheral assign ---------------------------------------------------------------------

/** Peripheral instances whose name contains every term of `query` (`spi` → SPI1 … SPI6). */
export function searchPeripherals(device: DeviceView, query: string, limit = 12): string[] {
  const terms = query.toUpperCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const exact = query.trim().toUpperCase();
  return Object.keys(device.peripherals)
    .filter((p) => terms.every((t) => p.toUpperCase().includes(t)))
    .sort(
      (a, b) =>
        Number(b.toUpperCase() === exact) - Number(a.toUpperCase() === exact) ||
        Number(b.toUpperCase().startsWith(terms[0]!)) - Number(a.toUpperCase().startsWith(terms[0]!)) ||
        a.localeCompare(b, 'en', { numeric: true }),
    )
    .slice(0, limit);
}

/** Signals selected by default when assigning a whole peripheral, by peripheral type prefix. */
const ESSENTIAL: [RegExp, string[]][] = [
  [/^(USART|UART|LPUART)/, ['TX', 'RX']],
  [/^SPI/, ['SCK', 'MISO', 'MOSI']],
  [/^I2C/, ['SCL', 'SDA']],
  [/^FDCAN/, ['TX', 'RX']],
  [/^QUADSPI/, ['CLK', 'BK1_NCS', 'BK1_IO0', 'BK1_IO1', 'BK1_IO2', 'BK1_IO3']],
  [/^SDMMC/, ['CK', 'CMD', 'D0', 'D1', 'D2', 'D3']],
  [/^USB_OTG/, ['DM', 'DP']],
];

export interface PeripheralFunction {
  function: string;
  /** Proposed signal name: the part after the instance, lower case (`SPI2_SCK` → `sck`). */
  name: string;
  /** Signal that already uses this function, if any. */
  assigned: string | null;
  /** Selected by default. */
  essential: boolean;
}

/** Every function of a peripheral instance, in natural order. */
export function peripheralFunctions(
  device: DeviceView,
  state: BoardState,
  peripheral: string,
): PeripheralFunction[] {
  const names = new Set<string>();
  for (const pin of device.pins) {
    if (pin.type !== 'io') continue;
    for (const s of pin.signals) if (s.peripheral === peripheral) names.add(s.name);
  }
  const type = device.peripherals[peripheral] ?? peripheral;
  const essential = ESSENTIAL.find(([re]) => re.test(type) || re.test(peripheral))?.[1];
  const signals = state.groups.flatMap((g) => g.signals);
  const fns = [...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return fns.map((fn) => {
    const suffix = fn.startsWith(`${peripheral}_`) ? fn.slice(peripheral.length + 1) : fn;
    return {
      function: fn,
      name: toName(suffix),
      assigned: signals.find((s) => s.function === fn)?.id ?? null,
      // Without a known essential set, small peripherals are taken whole; timers, ADCs etc. are picked.
      essential: essential ? essential.includes(suffix) : fns.length <= 4,
    };
  });
}

/**
 * Proposed pins for `functions` (free pins only), kept close together on the package.
 * `fixed` are choices the user made; they are kept and count as taken. `position` gives a pin's
 * location in the package drawing. Every anchor of the most constrained function is tried, the others
 * are added greedily nearest to the pins chosen so far.
 */
export function proposePins(
  device: DeviceView,
  state: BoardState,
  functions: string[],
  position: (pin: string) => { x: number; y: number } | undefined,
  fixed: Record<string, string> = {},
): Record<string, string | null> {
  const freeFor = (fn: string) =>
    pinsOffering(device, state, fn)
      .filter((o) => o.free)
      .map((o) => o.pin);
  const open = functions.filter((f) => !fixed[f]);
  const candidates = new Map(open.map((f) => [f, freeFor(f)]));
  const order = [...open].sort((a, b) => candidates.get(a)!.length - candidates.get(b)!.length);
  const dist = (a: string, b: string) => {
    const p = position(a);
    const q = position(b);
    return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
  };
  const complete = (anchor: string | null) => {
    const taken = new Set(Object.values(fixed));
    const chosen: Record<string, string | null> = {};
    let score = 0;
    for (const fn of order) {
      const placed = [...taken];
      const options = candidates.get(fn)!.filter((p) => !taken.has(p));
      let best: string | null = null;
      if (fn === order[0] && anchor) best = anchor;
      else {
        let bestCost = Infinity;
        for (const p of options) {
          const cost = placed.reduce((sum, q) => sum + dist(p, q), 0);
          if (cost < bestCost) [best, bestCost] = [p, cost];
        }
      }
      chosen[fn] = best;
      if (best) {
        score += placed.reduce((sum, q) => sum + dist(best!, q), 0);
        taken.add(best);
      } else score += 1e9;
    }
    return { chosen, score };
  };
  const anchors = order.length ? candidates.get(order[0]!)! : [];
  let best = complete(null);
  for (const a of anchors) {
    const c = complete(a);
    if (c.score < best.score) best = c;
  }
  const out: Record<string, string | null> = {};
  for (const fn of functions) out[fn] = fixed[fn] ?? best.chosen[fn] ?? null;
  return out;
}

/** Group and signal names: letters, digits and underscores, starting with a letter (board schema). */
export const isLogicalName = (s: string) => /^[A-Za-z][A-Za-z0-9_]*$/.test(s);

/** Name for a new group of a peripheral: the existing group of that peripheral, else derived from it. */
export const groupNameFor = (state: BoardState, peripheral: string) =>
  state.groups.find((g) => g.peripheral === peripheral)?.name ?? toName(peripheral);

/** A few peripherals to start a new board with: the first free instance of common types. */
export function starterPeripherals(device: DeviceView, state: BoardState): string[] {
  const used = new Set(state.groups.map((g) => g.peripheral));
  const out: string[] = [];
  for (const prefix of ['USART', 'SPI', 'I2C', 'FDCAN', 'TIM']) {
    const first = Object.keys(device.peripherals)
      .filter((p) => p.startsWith(prefix) && /\d$/.test(p) && !used.has(p))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
    if (first) out.push(first);
  }
  return out;
}
