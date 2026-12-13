import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../../../test/helpers/golden';
import { checkOrder, formatOrder, FormatError } from '../src/index';

const example = readFileSync(join(repoRoot, 'examples', 'sensorboard', 'sensorboard.pinmap.yaml'), 'utf8');

const messy = `# Board header comment
board: { name: x }
schema: pinmapr/board-1

device:
  pack: test@2026.01.0
  part: TESTMCU

groups:
  uart:
    signals:
      tx: { function: USART1_TX, pin: PA9, note: debug }
      # chip select of the IMU
      cs:
        init: high
        # the pin
        pin: PD14
        function: GPIO_Output
    note: Debug port
    peripheral: USART1
`;

describe('fmt', () => {
  it('the example board is in canonical order', () => {
    expect(checkOrder(example)).toEqual([]);
    expect(formatOrder(example)).toBe(example);
  });

  it('reports every mapping out of order with the first offending line', () => {
    expect(checkOrder(messy).map((f) => [f.path, f.line])).toEqual([
      ['', 2],
      ['device', 6],
      ['groups.uart', 11],
      ['groups.uart.signals.tx', 12],
      ['groups.uart.signals.cs', 15],
    ]);
  });

  it('reorders only fixed keys, keeps comments, blank lines, values and the order of groups/signals', () => {
    const fixed = formatOrder(messy);
    expect(fixed).toBe(`# Board header comment
schema: pinmapr/board-1
board: { name: x }

device:
  part: TESTMCU
  pack: test@2026.01.0

groups:
  uart:
    peripheral: USART1
    note: Debug port
    signals:
      tx: { pin: PA9, function: USART1_TX, note: debug }
      # chip select of the IMU
      cs:
        # the pin
        pin: PD14
        function: GPIO_Output
        init: high
`);
    expect(parse(fixed)).toEqual(parse(messy));
    expect(checkOrder(fixed)).toEqual([]);
    expect(formatOrder(fixed)).toBe(fixed);
  });

  it('keeps CRLF line endings', () => {
    expect(formatOrder(messy.replace(/\n/g, '\r\n'))).toBe(formatOrder(messy).replace(/\n/g, '\r\n'));
  });

  it('refuses multi-line flow mappings and broken YAML', () => {
    expect(() =>
      formatOrder('schema: x\nboard: {\n  name: x, # c\n  revision: A }\ndevice: {}\n'),
    ).not.toThrow();
    expect(() => formatOrder('board: { revision: A, # c\n  name: x }\nschema: x\n')).toThrow(FormatError);
    expect(() => formatOrder('a: [\n')).toThrow(FormatError);
  });
});
