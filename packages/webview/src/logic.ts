// Pure view logic of the board editor (no DOM, no Svelte): unit-tested with Vitest.
import type { BoardState, DevicePinView, DeviceView, SignalView } from '@pinmapr/model';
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

/** Peripheral instances a group may use: those of the type of the current peripheral, or all. */
export function peripheralOptions(device: DeviceView, current: string | null): string[] {
  const type = current ? device.peripherals[current] : undefined;
  return Object.keys(device.peripherals)
    .filter((p) => !type || device.peripherals[p] === type)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
