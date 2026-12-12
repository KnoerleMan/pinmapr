import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateBoard } from '@pinmapr/core';
import { repoRoot } from '../../../test/helpers/golden';
import { boardState, deviceView } from '../../vscode/src/editor/state';
import {
  filterSignals,
  functionOptions,
  peripheralOptions,
  pinsOffering,
  pinStatus,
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
