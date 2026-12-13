import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { expectGolden, fixtures, repoRoot } from '../../../test/helpers/golden';
import { applyEdits, editBoard, EditError, formatScalar, type BoardOperation } from '../src/index';

const example = readFileSync(join(repoRoot, 'examples', 'sensorboard', 'sensorboard.pinmap.yaml'), 'utf8');

/** Unified-style list of changed lines, enough to review that an edit is minimal. */
function lineDiff(before: string, after: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  return (
    [
      `@@ line ${start + 1}`,
      ...a.slice(start, endA + 1).map((l) => `-${l}`),
      ...b.slice(start, endB + 1).map((l) => `+${l}`),
    ].join('\n') + '\n'
  );
}

const cases: [string, BoardOperation][] = [
  ['move-flow-signal', { op: 'moveSignal', group: 'debug_uart', name: 'tx', pin: 'PB6' }],
  ['move-block-signal', { op: 'moveSignal', group: 'imu_spi', name: 'cs', pin: 'PD15' }],
  [
    'assign-into-flow-group',
    {
      op: 'assignSignal',
      group: 'ui',
      name: 'led_extra',
      pin: 'PE4',
      function: 'GPIO_Output',
      properties: { init: 'low' },
    },
  ],
  [
    'assign-new-group',
    { op: 'assignSignal', group: 'debug_swo', name: 'swo', pin: 'PB3', function: 'DEBUG_JTDO-SWO' },
  ],
  [
    'assign-existing-signal',
    { op: 'assignSignal', group: 'can', name: 'rx', pin: 'PB8', function: 'FDCAN1_RX' },
  ],
  ['remove-block-signal', { op: 'removeSignal', group: 'imu_spi', name: 'cs' }],
  ['remove-flow-signal', { op: 'removeSignal', group: 'analog', name: 'vbat_sense' }],
  ['change-peripheral', { op: 'changePeripheral', group: 'debug_uart', peripheral: 'USART2' }],
  ['add-peripheral', { op: 'changePeripheral', group: 'analog', peripheral: 'ADC1' }],
  ['remove-peripheral', { op: 'changePeripheral', group: 'can', peripheral: null }],
  [
    'set-property-flow-new',
    { op: 'setProperty', group: 'debug_uart', name: 'tx', property: 'pull', value: 'up' },
  ],
  [
    'set-property-flow-remove-last',
    { op: 'setProperty', group: 'analog', name: 'vbat_sense', property: 'note', value: null },
  ],
  [
    'set-property-flow-remove-middle',
    { op: 'setProperty', group: 'debug_uart', name: 'rx', property: 'function', value: null },
  ],
  [
    'set-property-block-existing',
    { op: 'setProperty', group: 'imu_spi', name: 'cs', property: 'init', value: 'low' },
  ],
  [
    'set-property-block-new',
    { op: 'setProperty', group: 'imu_spi', name: 'cs', property: 'note', value: 'IMU chip select, see U4' },
  ],
  [
    'set-property-quoting',
    { op: 'setProperty', group: 'ui', name: 'button', property: 'note', value: 'yes, active low: {pressed}' },
  ],
  [
    'set-ignore',
    { op: 'setIgnore', group: 'ui', name: 'button', rule: 'system-pin', reason: 'wake-up button' },
  ],
  ['reserve-pin', { op: 'setReserved', pin: 'PB2', reason: 'BOOT1 strap' }],
  ['unreserve-pin', { op: 'setReserved', pin: 'PH1', reason: null }],
  ['rename-flow-signal', { op: 'renameSignal', group: 'debug_uart', name: 'tx', to: 'txd' }],
  ['rename-block-signal', { op: 'renameSignal', group: 'imu_spi', name: 'cs', to: 'ncs' }],
  ['rename-group', { op: 'renameGroup', group: 'imu_spi', to: 'imu' }],
  ['add-group', { op: 'addGroup', group: 'motor_pwm', peripheral: 'TIM1', note: 'Gate driver U7' }],
  ['add-group-bare', { op: 'addGroup', group: 'spare' }],
  ['remove-group', { op: 'removeGroup', group: 'can' }],
  ['set-group-note-new', { op: 'setGroupNote', group: 'imu_spi', note: 'IMU U4 on SPI1' }],
  ['set-group-note-existing', { op: 'setGroupNote', group: 'sensor_i2c', note: '4k7 pull-ups' }],
  ['remove-group-note', { op: 'setGroupNote', group: 'sensor_i2c', note: null }],
  ['move-flow-signal-to-group', { op: 'moveSignalToGroup', group: 'ui', name: 'button', to: 'analog' }],
  ['move-block-signal-to-group', { op: 'moveSignalToGroup', group: 'imu_spi', name: 'cs', to: 'ui' }],
  ['move-signal-to-new-group', { op: 'moveSignalToGroup', group: 'ui', name: 'sensor_irq', to: 'imu_irq' }],
  ['set-default-existing', { op: 'setDefault', property: 'speed', value: 'medium' }],
  ['set-default-new', { op: 'setDefault', property: 'pull', value: 'up' }],
  ['remove-default', { op: 'setDefault', property: 'output', value: null }],
  ['set-integrity', { op: 'setDevice', field: 'integrity', value: 'sha256:' + '0'.repeat(64) }],
];

describe('editBoard on the example board', () => {
  it.each(cases)('%s', (name, operation) => {
    const { text, edits } = editBoard(example, operation);
    expect(parseDocument(text).errors).toEqual([]);
    expect(applyEdits(example, edits)).toBe(text);
    expectGolden(join(fixtures, 'edits', `${name}.diff`), lineDiff(example, text));
  });

  it('keeps all comments', () => {
    for (const [, op] of cases) {
      const { text } = editBoard(example, op);
      for (const comment of example.match(/#.*$/gm)!) {
        if (op.op === 'removeSignal' && op.name === 'cs' && comment.includes('chip select')) continue;
        expect(text).toContain(comment);
      }
    }
  });
});

describe('edge cases', () => {
  const minimal = `schema: pinmapr/board-1
board: { name: x }
device: { part: TESTMCU, pack: test@2026.01.0 }
groups:
  only:
    signals:
      a: { pin: PA0, function: GPIO_Input }
`;

  it('removing the last signal leaves an empty mapping', () => {
    expect(editBoard(minimal, { op: 'removeSignal', group: 'only', name: 'a' }).text).toBe(
      minimal.replace('    signals:\n      a: { pin: PA0, function: GPIO_Input }\n', '    signals: {}\n'),
    );
  });

  it('assigns into an empty mapping, writing block style where the file normally has it', () => {
    const empty = minimal.replace(
      '    signals:\n      a: { pin: PA0, function: GPIO_Input }\n',
      '    signals: {}\n',
    );
    expect(
      editBoard(empty, { op: 'assignSignal', group: 'only', name: 'b', pin: 'PA1', function: 'GPIO_Input' })
        .text,
    ).toBe(empty.replace('signals: {}', 'signals:\n      b: { pin: PA1, function: GPIO_Input }'));
    const noGroups = 'schema: pinmapr/board-1\ngroups: {} # none yet\n';
    expect(
      editBoard(noGroups, { op: 'assignSignal', group: 'g', name: 'b', pin: 'PA1', function: 'GPIO_Input' })
        .text,
    ).toBe(
      'schema: pinmapr/board-1\ngroups: # none yet\n  g:\n    signals:\n      b: { pin: PA1, function: GPIO_Input }\n',
    );
  });

  it('assigns into a null mapping', () => {
    const nul = minimal.replace(
      '    signals:\n      a: { pin: PA0, function: GPIO_Input }\n',
      '    signals: # later\n',
    );
    expect(
      editBoard(nul, { op: 'assignSignal', group: 'only', name: 'b', pin: 'PA1', function: 'GPIO_Input' })
        .text,
    ).toBe(
      nul.replace('signals: # later\n', 'signals: # later\n      b: { pin: PA1, function: GPIO_Input }\n'),
    );
  });

  it('creates a reserved section', () => {
    const { text } = editBoard(minimal, { op: 'setReserved', pin: 'PA13', reason: 'SWD' });
    expect(text).toBe(
      minimal.replace(
        'groups:\n  only:\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\n',
        'groups:\n  only:\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\nreserved:\n  PA13: SWD\n',
      ),
    );
  });

  it('is a no-op when the value does not change', () => {
    expect(editBoard(minimal, { op: 'moveSignal', group: 'only', name: 'a', pin: 'PA0' }).edits).toEqual([]);
  });

  it('adds a group and assigns into it (whole-peripheral assign)', () => {
    let text = editBoard(minimal, { op: 'addGroup', group: 'spi2', peripheral: 'SPI2' }).text;
    text = editBoard(text, {
      op: 'assignSignal',
      group: 'spi2',
      name: 'sck',
      pin: 'PB13',
      function: 'SPI2_SCK',
    }).text;
    text = editBoard(text, {
      op: 'assignSignal',
      group: 'spi2',
      name: 'miso',
      pin: 'PB14',
      function: 'SPI2_MISO',
    }).text;
    expect(text).toBe(
      minimal +
        '  spi2:\n    peripheral: SPI2\n    signals:\n' +
        '      sck: { pin: PB13, function: SPI2_SCK }\n      miso: { pin: PB14, function: SPI2_MISO }\n',
    );
  });

  it('creates a defaults section after device, and removes it with its last entry', () => {
    const withDefault = editBoard(minimal, { op: 'setDefault', property: 'pull', value: 'up' }).text;
    expect(withDefault).toBe(
      minimal.replace('pack: test@2026.01.0 }\n', 'pack: test@2026.01.0 }\n\ndefaults:\n  pull: up\n'),
    );
    expect(editBoard(withDefault, { op: 'setDefault', property: 'pull', value: null }).text).toBe(
      minimal.replace('pack: test@2026.01.0 }\n', 'pack: test@2026.01.0 }\n\n'),
    );
  });

  it('moves a signal into an empty group and refuses name collisions', () => {
    const two = minimal + '  other:\n    signals: {}\n';
    expect(editBoard(two, { op: 'moveSignalToGroup', group: 'only', name: 'a', to: 'other' }).text).toBe(
      minimal.replace('    signals:\n      a: { pin: PA0, function: GPIO_Input }\n', '    signals: {}\n') +
        '  other:\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\n',
    );
    const clash = minimal + '  other:\n    signals:\n      a: { pin: PA1, function: GPIO_Input }\n';
    expect(() =>
      editBoard(clash, { op: 'moveSignalToGroup', group: 'only', name: 'a', to: 'other' }),
    ).toThrow(EditError);
  });

  it('rejects renaming onto an existing name and missing groups', () => {
    const two = minimal + '      b: { pin: PA1, function: GPIO_Input }\n';
    expect(() => editBoard(two, { op: 'renameSignal', group: 'only', name: 'a', to: 'b' })).toThrow(
      EditError,
    );
    expect(() => editBoard(two, { op: 'renameGroup', group: 'nope', to: 'x' })).toThrow(EditError);
    expect(() => editBoard(two, { op: 'removeGroup', group: 'nope' })).toThrow(EditError);
    expect(() => editBoard(two, { op: 'addGroup', group: 'only' })).toThrow(EditError);
    expect(editBoard(two, { op: 'renameSignal', group: 'only', name: 'a', to: 'a' }).edits).toEqual([]);
  });

  it('rejects operations on missing signals', () => {
    expect(() => editBoard(minimal, { op: 'moveSignal', group: 'only', name: 'zz', pin: 'PA0' })).toThrow(
      EditError,
    );
    expect(() => editBoard('a: [', { op: 'removeSignal', group: 'g', name: 'x' })).toThrow(EditError);
  });

  it('quotes values that need it', () => {
    expect(formatScalar('PA9', true)).toBe('PA9');
    expect(formatScalar('yes', false)).toBe('"yes"');
    expect(formatScalar('a, b', true)).toBe('"a, b"');
    expect(formatScalar('a: b', false)).toBe('"a: b"');
  });

  it('handles CRLF files', () => {
    const crlf = minimal.replace(/\n/g, '\r\n');
    const { text } = editBoard(crlf, { op: 'moveSignal', group: 'only', name: 'a', pin: 'PA1' });
    expect(text).toBe(crlf.replace('pin: PA0', 'pin: PA1'));
  });
});
