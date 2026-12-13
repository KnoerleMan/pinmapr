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
const LABEL = 80;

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

/** Visible part of the package drawing: the SVG viewBox. */
export interface Viewport {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Strongest zoom: a twelfth of the package fills the view. */
export const MAX_ZOOM = 12;

export const fitViewport = (layout: Pick<PackageLayout, 'width' | 'height'>): Viewport => ({
  x: 0,
  y: 0,
  w: layout.width,
  h: layout.height,
});

/** Zoom factor of a viewport (1 = whole package). */
export const zoomOf = (layout: Pick<PackageLayout, 'width'>, v: Viewport) => layout.width / v.w;

/** Keep the viewport on the drawing; a viewport larger than the drawing is centred. */
export function clampViewport(layout: Pick<PackageLayout, 'width' | 'height'>, v: Viewport): Viewport {
  const axis = (pos: number, size: number, total: number) =>
    size >= total ? (total - size) / 2 : Math.min(Math.max(pos, 0), total - size);
  return { x: axis(v.x, v.w, layout.width), y: axis(v.y, v.h, layout.height), w: v.w, h: v.h };
}

/**
 * Zoom by `factor` (> 1 zooms in) around the drawing point (cx, cy), which stays where it is on screen.
 * The zoom is limited to 1 … MAX_ZOOM.
 */
export function zoomViewport(
  layout: Pick<PackageLayout, 'width' | 'height'>,
  v: Viewport,
  factor: number,
  cx = v.x + v.w / 2,
  cy = v.y + v.h / 2,
): Viewport {
  const zoom = Math.min(Math.max(zoomOf(layout, v) * factor, 1), MAX_ZOOM);
  const w = layout.width / zoom;
  const h = layout.height / zoom;
  const k = w / v.w;
  return clampViewport(layout, { x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k, w, h });
}

export const panViewport = (
  layout: Pick<PackageLayout, 'width' | 'height'>,
  v: Viewport,
  dx: number,
  dy: number,
): Viewport => clampViewport(layout, { ...v, x: v.x + dx, y: v.y + dy });

/** Centre the viewport on a point if the point is not inside it (with a margin). */
export function revealPoint(
  layout: Pick<PackageLayout, 'width' | 'height'>,
  v: Viewport,
  px: number,
  py: number,
): Viewport {
  const mx = v.w * 0.1;
  const my = v.h * 0.1;
  if (px >= v.x + mx && px <= v.x + v.w - mx && py >= v.y + my && py <= v.y + v.h - my) return v;
  return clampViewport(layout, { ...v, x: px - v.w / 2, y: py - v.h / 2 });
}

/**
 * Position of the pin an arrow key leads to from position `from` (`null`: the first pin). Positions,
 * not names: ball grids have many balls of the same name (VSS). Quad packages walk along the
 * outline (down/right: next pin number, up/left: previous); ball grids move by row and column.
 */
export function neighbourPin(
  layout: PackageLayout,
  from: string | null,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): string | null {
  const pins = layout.pins;
  if (!pins.length) return null;
  const i = from ? pins.findIndex((p) => p.pin.position === from) : -1;
  if (i < 0) return pins[0]!.pin.position;
  if (layout.kind === 'quad') {
    const byNumber = [...pins].sort((a, b) => Number(a.pin.position) - Number(b.pin.position));
    const j = byNumber.indexOf(pins[i]!);
    const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
    return byNumber[(j + step + byNumber.length) % byNumber.length]!.pin.position;
  }
  const cur = pins[i]!;
  const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[key];
  // Nearest ball in that direction (same row/column first).
  let best: PinShape | null = null;
  let bestCost = Infinity;
  for (const p of pins) {
    const ox = p.x - cur.x;
    const oy = p.y - cur.y;
    const along = ox * dx! + oy * dy!;
    if (along <= 0) continue;
    const across = Math.abs(dx ? oy : ox);
    const cost = along + across * 4;
    if (cost < bestCost) [best, bestCost] = [p, cost];
  }
  return (best ?? cur).pin.position;
}

/**
 * Pins matching a find query: every whitespace-separated term must occur in one of the pin name, its
 * position, the signal on it or a function it offers (`uart tx` → every pin offering a UART TX).
 * Null for an empty query.
 */
export function findPins(device: DeviceView, state: BoardState, query: string): Set<string> | null {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return null;
  const signals = state.groups.flatMap((g) => g.signals);
  const out = new Set<string>();
  for (const pin of device.pins) {
    const on = signals.filter((s) => s.pin === pin.name);
    const tokens = [pin.name, pin.position, ...on.flatMap((s) => [s.id, s.function]), ...pin.functions];
    // All terms in one token: `usart1 tx` means USART1_TX, not USART1_RTS plus FDCAN1_TX.
    if (tokens.some((tok) => terms.every((t) => tok.toLowerCase().includes(t)))) out.add(pin.name);
  }
  return out;
}
