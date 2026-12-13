import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { validateBoard, integrityOf } from '@pinmapr/core';
import type { Device } from '@pinmapr/model';
import { expectGolden, fixtures, repoRoot } from '../../../test/helpers/golden';
import {
  checkProfile,
  columnIndex,
  columnLetter,
  decode,
  guessProfile,
  importCsv,
  isUtf8,
  logicalName,
  parseCsv,
  ImportError,
} from '../src/index';

const csv = new Uint8Array(readFileSync(join(fixtures, 'csv', 'sensorboard-old.cp1252.csv')));
const deviceText = readFileSync(join(repoRoot, 'data', 'stm32h7', 'devices', 'STM32H743ZITx.json'), 'utf8');
const device = JSON.parse(deviceText) as Device;
const profile = checkProfile(
  parse(readFileSync(join(repoRoot, 'examples', 'migration', 'excel-export.profile.yaml'), 'utf8')),
);

describe('csv', () => {
  it('decodes Windows-1252 including the 0x80-0x9F range', () => {
    expect(decode(new Uint8Array([0x80, 0xb5, 0xd8, 0x93, 0x94]), 'windows-1252')).toBe('€µØ“”');
    expect(decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]), 'utf-8')).toBe('A');
    expect(isUtf8(new Uint8Array([0xb5]))).toBe(false);
  });

  it('parses quotes, escaped quotes, delimiters in quotes and CRLF', () => {
    expect(parseCsv('a;"b;c";"d ""e"""\r\n;x\r\n', ';')).toEqual([
      ['a', 'b;c', 'd "e"'],
      ['', 'x'],
    ]);
    expect(parseCsv('a,b', ',')).toEqual([['a', 'b']]);
  });

  it('converts column letters', () => {
    expect(columnIndex('A')).toBe(0);
    expect(columnIndex('AA')).toBe(26);
    expect(columnIndex('Pin')).toBeUndefined();
    expect(columnLetter(27)).toBe('AB');
  });

  it('derives logical names', () => {
    expect(logicalName('Debug UART', 'x')).toBe('debug_uart');
    expect(logicalName('Sensor I²C', 'x')).toBe('sensor_i2c');
    expect(logicalName('3V3 rail', 'x')).toBe('n_3v3_rail');
    expect(logicalName('  ', 'fallback')).toBe('fallback');
  });
});

describe('guessProfile', () => {
  it('detects encoding, delimiter, header row, columns, pin style and value maps', () => {
    const { profile: p } = guessProfile(csv);
    expect(p).toMatchObject({
      encoding: 'windows-1252',
      delimiter: ';',
      headerRow: 4,
      columns: {
        pin: 'Pin',
        group: 'Block',
        signal: 'Signal name',
        function: 'Function',
        init: 'Init',
        note: 'Comment',
      },
      values: { init: { '0': 'low', '1': 'high' }, pull: { PU: 'up', '-': 'none' } },
    });
    expect(p.transforms?.pin?.[0]?.pattern).toBeDefined();
  });

  it('handles a plain UTF-8 comma file', () => {
    const { profile: p } = guessProfile(new TextEncoder().encode('Pin,Net,Mode\nPA9,TX,USART1_TX\n'));
    expect(p).toMatchObject({
      encoding: 'utf-8',
      delimiter: ',',
      headerRow: 1,
      columns: { pin: 'Pin', signal: 'Net', function: 'Mode' },
    });
  });
});

describe('importCsv', () => {
  const run = () =>
    importCsv({
      bytes: csv,
      fileName: 'sensorboard-old.cp1252.csv',
      profile,
      device,
      pack: 'stm32h7@2026.12.0',
      integrity: integrityOf(deviceText),
      boardName: 'sensorboard',
      reportName: 'sensorboard-old.import-report.md',
    });

  it('produces a valid board and a report that lists every row', () => {
    const r = run();
    const validation = validateBoard({ boardText: r.boardText, boardFile: 'b.pinmap.yaml', deviceText });
    expect(validation.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(validation.diagnostics.map((d) => d.rule)).toEqual([
      'i2c-push-pull', // the old sheet only says "OD" in a comment
      'i2c-push-pull',
      'todo',
      'todo',
      'system-pin',
    ]);
    // Rows 5..25 except the empty row 24: every one has an outcome.
    expect(r.rows.map((x) => x.row)).toEqual([...Array.from({ length: 19 }, (_, i) => i + 5), 25]);
    expect(r.emptyRows).toBe(1);
    expect(r.rows.find((x) => x.row === 23)).toMatchObject({ status: 'filtered' });
    expect(r.rows.filter((x) => x.status === 'todo').map((x) => x.signal)).toEqual([
      'ui.buzzer',
      'ui.old_testpoint',
    ]);
    expectGolden(join(fixtures, 'csv', 'expected', 'sensorboard-old.pinmap.yaml'), r.boardText);
    expectGolden(join(fixtures, 'csv', 'expected', 'sensorboard-old.import-report.md'), r.report);
  });

  it('keeps the original values of unresolvable cells in the note', () => {
    const board = parse(run().boardText) as {
      groups: Record<string, { signals: Record<string, { pin: string; note?: string }> }>;
    };
    expect(board.groups['ui']!.signals['old_testpoint']).toMatchObject({
      pin: 'TODO',
      note: 'entfällt?; original pin: PQ.1',
    });
  });

  it('rejects unknown columns and invalid profiles', () => {
    expect(() => checkProfile({ delimiter: ';' })).toThrow(ImportError);
    expect(() =>
      importCsv({
        ...{ bytes: csv, fileName: 'x', device, pack: 'p@2026.01.0', boardName: 'b', reportName: 'r' },
        profile: { ...profile, columns: { pin: 'Nope' } },
      }),
    ).toThrow(/Column 'Nope'/);
  });
});
