import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Device } from '@pinmapr/model';
import { validateBoard } from '@pinmapr/core';
import { repoRoot } from '../../../test/helpers/golden';
import { boardState, deviceView } from '../../vscode/src/editor/state';
import {
  clampViewport,
  dropTargets,
  findPins,
  fitViewport,
  layoutPackage,
  MAX_ZOOM,
  neighbourPin,
  panViewport,
  pinStates,
  revealPoint,
  rowIndex,
  zoomOf,
  zoomViewport,
} from '../src/package';

const devices = join(repoRoot, 'data', 'stm32h7', 'devices');
const viewOf = (part: string) => {
  const deviceText = readFileSync(join(devices, `${part}.json`), 'utf8');
  const d = JSON.parse(deviceText) as Device;
  const boardText = `schema: pinmapr/board-1\nboard: { name: x }\ndevice: { part: ${d.part}, pack: stm32h7@2026.12.0 }\ngroups: {}\n`;
  return deviceView(validateBoard({ boardText, boardFile: 'b', deviceText }).index!);
};

describe('package layout', () => {
  it('quad: pin 1 top of the left side, counterclockwise, no overlaps', () => {
    const layout = layoutPackage(viewOf('STM32H743ZITx'));
    expect(layout.kind).toBe('quad');
    expect(layout.pins).toHaveLength(144);
    const at = (pos: string) => layout.pins.find((p) => p.pin.position === pos)!;
    const { body } = layout;
    expect(at('1').x + at('1').w).toBe(body.x); // left edge
    expect(at('1').y).toBeLessThan(at('36').y); // going down
    expect(at('37').y).toBe(body.y + body.h); // bottom edge
    expect(at('73').x).toBe(body.x + body.w); // right edge
    expect(at('109').y + at('109').h).toBe(body.y); // top edge
    expect(at('144').x).toBeLessThan(at('109').x); // top goes right → left
    // Every label sits on the centre line of its pin (text is centred on the anchor).
    for (const p of layout.pins) {
      const vertical = p.label!.rotate !== 0;
      if (vertical) expect(p.label!.x).toBe(p.x + p.w / 2);
      else expect(p.label!.y).toBe(p.y + p.h / 2);
    }
    const boxes = layout.pins.map((p) => `${p.x},${p.y}`);
    expect(new Set(boxes).size).toBe(boxes.length);
  });

  it('grid: JEDEC row order and every ball in its cell', () => {
    expect(['A', 'H', 'J', 'R', 'T', 'AA'].map(rowIndex)).toEqual([0, 7, 8, 14, 15, 20]);
    const layout = layoutPackage(viewOf('STM32H743VIHx'));
    expect(layout.kind).toBe('grid');
    expect(layout.rows).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K']);
    expect(layout.columns).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const a1 = layout.pins.find((p) => p.pin.position === 'A1')!;
    const k10 = layout.pins.find((p) => p.pin.position === 'K10')!;
    expect(a1.x).toBeLessThan(k10.x);
    expect(a1.y).toBeLessThan(k10.y);
    expect(layoutPackage(viewOf('STM32H743XIHx')).pins).toHaveLength(265);
  });
});

describe('pin states and drop targets', () => {
  const dir = join(repoRoot, 'examples', 'sensorboard');
  const deviceText = readFileSync(join(dir, '.pinmapr/devices/STM32H743ZITx.json'), 'utf8');
  const run = (text: string) => {
    const r = validateBoard({ boardText: text, boardFile: 'b', deviceText });
    return { state: boardState(r, 'b', 1), device: deviceView(r.index!) };
  };
  const boardText = readFileSync(join(dir, 'sensorboard.pinmap.yaml'), 'utf8');

  it('finds pins by name, position, signal and offered function', () => {
    const { state, device } = run(boardText);
    expect(findPins(device, state, ' ')).toBeNull();
    expect([...findPins(device, state, 'debug_uart.tx')!]).toEqual(['PA9']);
    expect([...findPins(device, state, 'pa10')!]).toEqual(['PA10']);
    expect(findPins(device, state, 'usart1 tx')).toEqual(new Set(['PA9', 'PB6', 'PB14']));
  });

  it('colours assigned, reserved, free, power and conflicting pins', () => {
    const { state, device } = run(boardText.replace('rx: { pin: PA10,', 'rx: { pin: PA9,'));
    const states = pinStates(device, state);
    expect(states.get('PA9')).toBe('conflict');
    expect(states.get('PB8')).toBe('assigned');
    expect(states.get('PA13')).toBe('reserved');
    expect(states.get('PA0')).toBe('free');
    expect(states.get('VDD')).toBe('power');
  });

  it('drop targets offer the function', () => {
    const { device } = run(boardText);
    expect([...dropTargets(device, 'USART1_TX', 'PA9')].sort()).toEqual(['PB14', 'PB6']);
  });
});

describe('package viewport', () => {
  const layout = { width: 1000, height: 800 };
  const fit = fitViewport(layout);

  it('zooms around a point that stays in place', () => {
    const v = zoomViewport(layout, fit, 2, 250, 200);
    expect(v).toEqual({ x: 125, y: 100, w: 500, h: 400 });
    expect(zoomOf(layout, v)).toBe(2);
    // The point keeps its relative position in the view.
    expect((250 - v.x) / v.w).toBeCloseTo(250 / 1000);
  });

  it('limits the zoom to 1 … MAX_ZOOM and keeps the view on the drawing', () => {
    expect(zoomViewport(layout, fit, 0.5)).toEqual(fit);
    expect(zoomOf(layout, zoomViewport(layout, fit, 100))).toBe(MAX_ZOOM);
    const v = zoomViewport(layout, fit, 4, 0, 0);
    expect(v).toEqual({ x: 0, y: 0, w: 250, h: 200 });
    expect(panViewport(layout, v, -50, -50)).toEqual(v);
    expect(panViewport(layout, v, 10_000, 10_000)).toEqual({ x: 750, y: 600, w: 250, h: 200 });
    expect(clampViewport(layout, { x: 30, y: 30, w: 1000, h: 800 })).toEqual(fit);
  });

  it('reveals a point outside the view by centring on it', () => {
    const v = zoomViewport(layout, fit, 4, 0, 0);
    expect(revealPoint(layout, v, 100, 100)).toBe(v);
    expect(revealPoint(layout, v, 500, 400)).toEqual({ x: 375, y: 300, w: 250, h: 200 });
  });
});

describe('keyboard navigation', () => {
  it('quad: walks along the outline and wraps', () => {
    const layout = layoutPackage(viewOf('STM32H743ZITx'));
    expect(neighbourPin(layout, null, 'ArrowDown')).toBe(layout.pins[0]!.pin.position);
    expect(neighbourPin(layout, '1', 'ArrowDown')).toBe('2');
    expect(neighbourPin(layout, '2', 'ArrowLeft')).toBe('1');
    expect(neighbourPin(layout, '1', 'ArrowUp')).toBe('144');
  });

  it('grid: moves by row and column, stays at the edge', () => {
    const layout = layoutPackage(viewOf('STM32H743VIHx'));
    expect(neighbourPin(layout, 'B2', 'ArrowRight')).toBe('B3');
    expect(neighbourPin(layout, 'B2', 'ArrowDown')).toBe('C2');
    expect(neighbourPin(layout, 'B2', 'ArrowUp')).toBe('A2');
    expect(neighbourPin(layout, 'A1', 'ArrowUp')).toBe('A1');
  });
});
