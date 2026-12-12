import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { expectGolden, fixtures } from '../../../test/helpers/golden';
import { cli, tempProject } from './harness';

let project: ReturnType<typeof tempProject>;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.cleanup());

describe('pinmapr report', () => {
  it.each(['md', 'html', 'csv'])('writes the %s pin table', async (format) => {
    const r = await cli(['report', 'sensorboard.pinmap.yaml', '-f', format], project.dir);
    expect(r.code).toBe(0);
    expectGolden(join(fixtures, 'reports', `sensorboard.${format}`), r.stdout);
  });

  it('lists every package pin with its status', async () => {
    const r = await cli(['report', 'sensorboard.pinmap.yaml', '-f', 'csv'], project.dir);
    const lines = r.stdout.trim().split('\n');
    expect(lines).toHaveLength(145);
    expect(lines).toContain('PA9,101,io,assigned,debug_uart.tx,USART1_TX,7,alternate,none,low,push-pull,,');
    expect(lines).toContain('PA13,105,io,reserved,,,,,,,,,SWD debug (SWDIO)');
    expect(lines).toContain('PC0,26,io,assigned,analog.vbat_sense,ADC1_INP10,,analog,,,,,Divider 1:4');
  });

  it('--assigned-only and --delimiter', async () => {
    const r = await cli(
      [
        'report',
        'sensorboard.pinmap.yaml',
        '-f',
        'csv',
        '--assigned-only',
        '--delimiter',
        ';',
        '-o',
        'pins.csv',
      ],
      project.dir,
    );
    expect(r.code).toBe(0);
    const lines = project.read('pins.csv').trim().split('\n');
    expect(lines).toHaveLength(1 + 16 + 4);
    expect(lines[0]).toBe('Pin;Position;Type;Status;Signal;Function;AF;Mode;Pull;Speed;Output;Init;Note');
  });

  it('refuses boards with errors and unknown formats', async () => {
    expect((await cli(['report', 'broken.pinmap.yaml'], project.dir)).code).toBe(1);
    expect((await cli(['report', 'sensorboard.pinmap.yaml', '-f', 'pdf'], project.dir)).code).toBe(2);
  });
});
