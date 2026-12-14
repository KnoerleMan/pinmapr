import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateBoard } from '@pinmapr/core';
import { repoRoot } from '../../../test/helpers/golden';
import { boardState, deviceView } from '../../vscode/src/editor/state';
import { layoutPackage } from '../src/package';
import {
  filterSignals,
  functionOptions,
  missingFunctions,
  peripheralOptions,
  peripheralFunctions,
  pinsOffering,
  pinStatus,
  propertyEdits,
  proposePins,
  searchPeripherals,
  searchFunctions,
  sortSignals,
  statusText,
  suggestNames,
} from '../src/logic';

const dir = join(repoRoot, 'examples', 'sensorboard');
const boardText = readFileSync(join(dir, 'sensorboard.pinmap.yaml'), 'utf8');
const deviceText = readFileSync(join(dir, '.pinmapr', 'devices', 'STM32H743ZITx.json'), 'utf8');
const result = validateBoard({ boardText, boardFile: 'b', deviceText });
const state = boardState(result, 'b', 1);
const device = deviceView(result.index!);
const all = state.groups.flatMap((g) => g.signals);

describe('pins and functions', () => {
  it('pin status', () => {
    expect(statusText(pinStatus(state, 'PA9'))).toBe('used by debug_uart.tx');
    expect(statusText(pinStatus(state, 'PA9', 'debug_uart.tx'))).toBe('free');
    expect(statusText(pinStatus(state, 'PA13'))).toBe('reserved: SWD debug (SWDIO)');
  });

  it('pins offering a function, free first', () => {
    const pins = pinsOffering(device, state, 'USART1_TX');
    expect(pins.map((p) => [p.pin, p.mux, p.free])).toEqual([
      ['PB14', 'AF4', true],
      ['PB6', 'AF7', true],
      ['PA9', 'AF7', false],
    ]);
  });

  it('searches functions by terms, exact match first', () => {
    expect(searchFunctions(device, 'usart2 tx')).toEqual(['USART2_TX']);
    expect(searchFunctions(device, 'SPI1_SCK')[0]).toBe('SPI1_SCK');
    expect(searchFunctions(device, '  ')).toEqual([]);
  });

  it('function options of a signal include TODO', () => {
    const tx = all.find((s) => s.id === 'debug_uart.tx')!;
    const options = functionOptions(device, tx);
    expect(options).toContain('USART1_TX');
    expect(options.at(-1)).toBe('TODO');
    expect(options).not.toContain('SPI1_SCK');
  });

  it('peripheral options of the same type', () => {
    const opts = peripheralOptions(device, 'USART1');
    expect(opts).toContain('USART2');
    expect(opts).not.toContain('SPI1');
  });
});

describe('names for new signals', () => {
  it('uses the existing group of the peripheral and a unique name', () => {
    expect(suggestNames(device, state, 'USART1_TX')).toEqual({ group: 'debug_uart', name: 'tx_2' });
    expect(suggestNames(device, state, 'USART2_RTS')).toEqual({ group: 'usart2', name: 'rts' });
    expect(suggestNames(device, state, 'GPIO_Output')).toEqual({ group: 'gpio', name: 'output' });
  });
});

describe('table', () => {
  it('filters by all terms and sorts naturally, stable', () => {
    // `high` matches the speed of sck/miso/mosi and the init level of cs.
    expect(filterSignals(state, 'spi high').map((s) => s.id)).toEqual([
      'imu_spi.sck',
      'imu_spi.miso',
      'imu_spi.mosi',
      'imu_spi.cs',
    ]);
    expect(filterSignals(state, 'pa9').map((s) => s.id)).toEqual(['debug_uart.tx']);
    const byPin = sortSignals(all, 'pin', false).map((s) => s.pin);
    expect(byPin.slice(0, 4)).toEqual(['PA4', 'PA5', 'PA6', 'PA9']);
    expect(sortSignals(all, null, false)).toBe(all);
    expect(sortSignals(all, 'pin', true)[0]!.pin).toBe('PE3');
  });
});

describe('whole-peripheral assign', () => {
  const layout = layoutPackage(device);
  const position = (pin: string) => {
    const p = layout.pins.find((x) => x.pin.name === pin);
    return p && { x: p.x + p.w / 2, y: p.y + p.h / 2 };
  };

  it('finds peripheral instances, exact match first', () => {
    expect(searchPeripherals(device, 'spi').slice(0, 3)).toEqual(['SPI1', 'SPI2', 'SPI3']);
    expect(searchPeripherals(device, 'usart2')[0]).toBe('USART2');
    expect(searchPeripherals(device, ' ')).toEqual([]);
  });

  it('lists the functions of an instance with names, essentials and existing assignments', () => {
    const spi2 = peripheralFunctions(device, state, 'SPI2');
    expect(spi2.filter((f) => f.essential).map((f) => f.name)).toEqual(['miso', 'mosi', 'sck']);
    expect(spi2.find((f) => f.function === 'SPI2_NSS')).toMatchObject({ name: 'nss', essential: false });
    const spi1 = peripheralFunctions(device, state, 'SPI1');
    expect(spi1.find((f) => f.function === 'SPI1_SCK')!.assigned).toBe('imu_spi.sck');
    // Timers have many functions: nothing is preselected.
    expect(peripheralFunctions(device, state, 'TIM1').some((f) => f.essential)).toBe(false);
  });

  it('proposes distinct free pins close together and keeps fixed choices', () => {
    const fns = ['SPI2_SCK', 'SPI2_MISO', 'SPI2_MOSI'];
    const pins = proposePins(device, state, fns, position);
    const chosen = fns.map((f) => pins[f]!);
    expect(new Set(chosen).size).toBe(3);
    for (const [fn, pin] of Object.entries(pins)) {
      const option = pinsOffering(device, state, fn).find((o) => o.pin === pin)!;
      expect(option.free).toBe(true);
    }
    // Close together: no two pins further apart than a quarter of the package outline.
    const span = Math.max(
      ...chosen.flatMap((a) =>
        chosen.map((b) => Math.hypot(position(a)!.x - position(b)!.x, position(a)!.y - position(b)!.y)),
      ),
    );
    expect(span).toBeLessThan(layout.width / 4);
    const fixed = proposePins(device, state, fns, position, { SPI2_SCK: 'PA9' });
    expect(fixed['SPI2_SCK']).toBe('PA9');
    expect(Object.values(fixed)).not.toContain(null);
  });
});

describe('signal editing', () => {
  const sig = (id: string) => all.find((s) => s.id === id)!;

  it('property edits: only real changes; empty means "use the default"', () => {
    const tx = sig('debug_uart.tx');
    expect(propertyEdits(tx, 'pull', '')).toEqual([]);
    expect(propertyEdits(tx, 'pull', 'up')).toEqual([
      { op: 'setProperty', group: 'debug_uart', name: 'tx', property: 'pull', value: 'up' },
    ]);
    expect(propertyEdits(tx, 'pin', 'PA9')).toEqual([]);
    expect(propertyEdits(tx, 'note', '  ')).toEqual([]);
    const scl = sig('sensor_i2c.scl');
    expect(propertyEdits(scl, 'output', 'open-drain')).toEqual([]);
    expect(propertyEdits(scl, 'output', '')).toEqual([
      { op: 'setProperty', group: 'sensor_i2c', name: 'scl', property: 'output', value: null },
    ]);
  });

  it('switching a signal to GPIO_Output also sets the required init level', () => {
    expect(propertyEdits(sig('ui.button'), 'function', 'GPIO_Output')).toEqual([
      { op: 'setProperty', group: 'ui', name: 'button', property: 'function', value: 'GPIO_Output' },
      { op: 'setProperty', group: 'ui', name: 'button', property: 'init', value: 'low' },
    ]);
  });

  it('missing functions of a peripheral: essential ones not yet assigned', () => {
    expect(missingFunctions(device, state, 'SPI2_SCK')).toEqual({
      peripheral: 'SPI2',
      functions: ['SPI2_MISO', 'SPI2_MOSI'],
    });
    // USART1 TX and RX are both on the board.
    expect(missingFunctions(device, state, 'USART1_CTS')).toBeNull();
    expect(missingFunctions(device, state, 'GPIO_Output')).toBeNull();
  });
});
