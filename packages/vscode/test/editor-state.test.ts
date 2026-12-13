import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateBoard } from '@pinmapr/core';
import { repoRoot } from '../../../test/helpers/golden';
import { boardState, deviceView } from '../src/editor/state';
import { minimalEdit } from '../src/editor/minimal-edit';

const dir = join(repoRoot, 'examples', 'sensorboard');
export const exampleBoard = readFileSync(join(dir, 'sensorboard.pinmap.yaml'), 'utf8');
export const exampleDevice = readFileSync(join(dir, '.pinmapr', 'devices', 'STM32H743ZITx.json'), 'utf8');
const validate = (text: string) =>
  validateBoard({ boardText: text, boardFile: 'b', deviceText: exampleDevice });

describe('boardState', () => {
  it('lists groups and signals with effective and explicit values', () => {
    const state = boardState(validate(exampleBoard), 'sensorboard.pinmap.yaml', 3);
    expect(state).toMatchObject({
      file: 'sensorboard.pinmap.yaml',
      version: 3,
      name: 'sensorboard',
      part: 'STM32H743ZITx',
      problem: null,
    });
    expect(state.groups.map((g) => g.name)).toEqual([
      'debug_uart',
      'sensor_i2c',
      'imu_spi',
      'can',
      'analog',
      'ui',
    ]);
    const rx = state.groups[0]!.signals[1]!;
    expect(rx).toMatchObject({
      id: 'debug_uart.rx',
      pin: 'PA10',
      af: 7,
      pull: 'up',
      speed: 'low',
      explicit: ['pull'],
    });
    expect(exampleBoard.slice(rx.offset, rx.offset + 3)).toBe('rx:');
    expect(state.reserved).toContainEqual({ pin: 'PA13', reason: 'SWD debug (SWDIO)' });
    expect(state.diagnostics).toEqual([]);
  });

  it('assigns group-level diagnostics to their group', () => {
    const text = exampleBoard.replace(
      '      sda: { pin: PB9, function: I2C1_SDA, output: open-drain }\n',
      '',
    );
    const state = boardState(validate(text), 'b', 1);
    const d = state.diagnostics.find((x) => x.rule === 'peripheral-incomplete');
    expect(d).toMatchObject({ group: 'sensor_i2c', signal: null });
  });

  it('explains files that cannot be shown', () => {
    expect(boardState(validate('groups: [\n'), 'b', 1).problem).toMatch(/YAML syntax errors \(line \d+\)/);
    expect(boardState(validate('- a\n'), 'b', 1).problem).toBe('The file is not a pinmapr board file.');
  });
});

describe('deviceView', () => {
  it('lists pins with their functions and mux', () => {
    const view = deviceView(validate(exampleBoard).index!);
    const pa9 = view.pins.find((p) => p.name === 'PA9')!;
    expect(pa9.functions.slice(0, 4)).toEqual(['GPIO_Input', 'GPIO_Output', 'GPIO_Analog', 'GPIO_EXTI']);
    expect(pa9.signals).toContainEqual({ name: 'USART1_TX', kind: 'af', af: 7, peripheral: 'USART1' });
    expect(view.peripherals['USART1']).toBe('USART');
  });
});

describe('minimalEdit', () => {
  it('replaces only the changed middle part', () => {
    expect(minimalEdit('abcXYZdef', 'abcQdef')).toEqual([{ offset: 3, length: 3, text: 'Q' }]);
    expect(minimalEdit('same', 'same')).toEqual([]);
    expect(minimalEdit('aa', 'aaa')).toEqual([{ offset: 2, length: 0, text: 'a' }]);
  });
});
