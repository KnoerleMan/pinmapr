// Package drawing: pure geometry (unit-tested). Quad packages (LQFP, QFN, …) place numbered pins
// counterclockwise around the body, starting top-left; ball grid packages place balls in rows and columns.
import type { BoardState, DevicePinView, DeviceView } from '@pinmapr/model';

export type PinState = 'assigned' | 'conflict' | 'reserved' | 'free' | 'power' | 'other';

export interface PinShape {
  pin: DevicePinView;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Label anchor (on the pin's centre line; the text is centred on it) and rotation (quad: outside the body; grid: none, the ball is labelled inside). */
  label: { x: number; y: number; rotate: number; anchor: 'start' | 'end' | 'middle' } | null;
}

export interface PackageLayout {
  kind: 'quad' | 'grid';
  width: number;
  height: number;
  body: { x: number; y: number; w: number; h: number };
  pins: PinShape[];
  /** Grid only: row letters and column numbers for the axis labels. */
  rows: string[];
  columns: number[];
}

const PITCH = 14;
const PIN_LEN = 18;
const LABEL = 64;

/** JEDEC ball row order: A..Z without I, O, Q, S, X, Z, then AA, AB, … */
export function rowIndex(row: string): number {
  const letters = 'ABCDEFGHJKLMNPRTUVWY';
  if (row.length === 1) return letters.indexOf(row);
  return letters.length * (letters.indexOf(row[0]!) + 1) + letters.indexOf(row[1]!);
}

export function layoutPackage(device: DeviceView): PackageLayout {
  const grid = device.pins.every((p) => /^[A-Z]{1,2}\d+$/.test(p.position));
  return grid ? layoutGrid(device) : layoutQuad(device);
}

function layoutQuad(device: DeviceView): PackageLayout {
  const numbered = device.pins.filter((p) => /^\d+$/.test(p.position));
  const total = Math.max(...numbered.map((p) => Number(p.position)));
  const perSide = Math.ceil(total / 4);
  const side = perSide * PITCH + PITCH;
  const offset = LABEL + PIN_LEN;
  const body = { x: offset, y: offset, w: side, h: side };
  const size = side + 2 * offset;
  const pins: PinShape[] = numbered.map((pin) => {
    const n = Number(pin.position) - 1;
    const s = Math.floor(n / perSide);
    const i = n % perSide;
    const along = PITCH + i * PITCH - PITCH / 2 + 2;
    const t = PITCH - 4;
    switch (s) {
      case 0: // left, top → bottom
        return {
          pin,
          x: offset - PIN_LEN,
          y: offset + along,
          w: PIN_LEN,
          h: t,
          label: { x: offset - PIN_LEN - 3, y: offset + along + t / 2, rotate: 0, anchor: 'end' },
        };
      case 1: // bottom, left → right
        return {
          pin,
          x: offset + along,
          y: offset + side,
          w: t,
          h: PIN_LEN,
          label: { x: offset + along + t / 2, y: offset + side + PIN_LEN + 3, rotate: 90, anchor: 'start' },
        };
      case 2: // right, bottom → top
        return {
          pin,
          x: offset + side,
          y: offset + side - along - t,
          w: PIN_LEN,
          h: t,
          label: {
            x: offset + side + PIN_LEN + 3,
            y: offset + side - along - t / 2,
            rotate: 0,
            anchor: 'start',
          },
        };
      default: // top, right → left
        return {
          pin,
          x: offset + side - along - t,
          y: offset - PIN_LEN,
          w: t,
          h: PIN_LEN,
          label: { x: offset + side - along - t / 2, y: offset - PIN_LEN - 3, rotate: -90, anchor: 'start' },
        };
    }
  });
  return { kind: 'quad', width: size, height: size, body, pins, rows: [], columns: [] };
}

function layoutGrid(device: DeviceView): PackageLayout {
  const parsed = device.pins.map((pin) => {
    const m = /^([A-Z]{1,2})(\d+)$/.exec(pin.position)!;
    return { pin, row: m[1]!, col: Number(m[2]) };
  });
  const rows = [...new Set(parsed.map((p) => p.row))].sort((a, b) => rowIndex(a) - rowIndex(b));
  const columns = [...new Set(parsed.map((p) => p.col))].sort((a, b) => a - b);
  const cell = 34;
  const margin = 24;
  const body = { x: margin, y: margin, w: columns.length * cell, h: rows.length * cell };
  const pins: PinShape[] = parsed.map(({ pin, row, col }) => ({
    pin,
    x: margin + columns.indexOf(col) * cell + 2,
    y: margin + rows.indexOf(row) * cell + 2,
    w: cell - 4,
    h: cell - 4,
    label: null,
  }));
  return { kind: 'grid', width: body.w + 2 * margin, height: body.h + 2 * margin, body, pins, rows, columns };
}

/** State of every pin for colouring. */
export function pinStates(device: DeviceView, state: BoardState): Map<string, PinState> {
  const users = new Map<string, string[]>();
  for (const s of state.groups.flatMap((g) => g.signals))
    users.set(s.pin, [...(users.get(s.pin) ?? []), s.id]);
  const errors = new Set(
    state.diagnostics.filter((d) => d.severity === 'error' && d.signal).map((d) => d.signal!),
  );
  const reserved = new Set(state.reserved.map((r) => r.pin));
  const out = new Map<string, PinState>();
  for (const pin of device.pins) {
    const by = users.get(pin.name) ?? [];
    let s: PinState;
    if (by.length > 1 || (by.length === 1 && (errors.has(by[0]!) || reserved.has(pin.name)))) s = 'conflict';
    else if (by.length === 1) s = 'assigned';
    else if (reserved.has(pin.name)) s = 'reserved';
    else if (pin.type === 'io') s = 'free';
    else if (pin.type === 'power') s = 'power';
    else s = 'other';
    out.set(pin.name, s);
  }
  return out;
}

/** Pins a signal with function `fn` may be dragged to (offering the function; not the current pin). */
export function dropTargets(device: DeviceView, fn: string, current: string): Set<string> {
  return new Set(
    device.pins
      .filter((p) => p.type === 'io' && p.name !== current && p.functions.includes(fn))
      .map((p) => p.name),
  );
}
