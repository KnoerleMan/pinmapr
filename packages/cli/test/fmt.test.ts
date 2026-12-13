import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cli, tempProject } from './harness';

let project: ReturnType<typeof tempProject>;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.cleanup());

describe('pinmapr fmt', () => {
  it('--check passes for the example and fails, with lines, for a reordered board', async () => {
    expect(await cli(['fmt', '--check', 'sensorboard.pinmap.yaml'], project.dir)).toEqual({
      code: 0,
      stdout: 'OK\n',
      stderr: '',
    });
    const text = project.read('sensorboard.pinmap.yaml');
    project.write(
      'sensorboard.pinmap.yaml',
      text
        .replace('tx: { pin: PA9, function: USART1_TX }', 'tx: { function: USART1_TX, pin: PA9 }')
        .replace(
          '  can:\n    peripheral: FDCAN1\n    signals:\n      rx: { pin: PD0, function: FDCAN1_RX }\n      tx: { pin: PD1, function: FDCAN1_TX }\n',
          '  can:\n    signals:\n      rx: { pin: PD0, function: FDCAN1_RX }\n      tx: { pin: PD1, function: FDCAN1_TX }\n    peripheral: FDCAN1\n',
        ),
    );
    const before = project.read('sensorboard.pinmap.yaml');
    const r = await cli(['fmt', '--check'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stdout).toMatch(
      /^sensorboard\.pinmap\.yaml:31: groups\.debug_uart\.signals\.tx: keys in order pin, function\n/,
    );
    expect(r.stdout).toContain('sensorboard.pinmap.yaml:54: groups.can: keys in order peripheral, signals\n');
    expect(r.stdout).toContain('1 file(s) not in canonical order; run pinmapr fmt');
    expect(project.read('sensorboard.pinmap.yaml')).toBe(before); // --check writes nothing
    // fmt restores the original file exactly.
    expect((await cli(['fmt', 'sensorboard.pinmap.yaml'], project.dir)).code).toBe(0);
    expect(project.read('sensorboard.pinmap.yaml')).toBe(text);
    expect(before).not.toBe(text);
  });

  it('rewrites only the keys out of order; a second run changes nothing', async () => {
    const text = project.read('sensorboard.pinmap.yaml');
    project.write(
      'sensorboard.pinmap.yaml',
      text.replace('tx: { pin: PA9, function: USART1_TX }', 'tx: { function: USART1_TX, pin: PA9 }'),
    );
    const r = await cli(['fmt', 'sensorboard.pinmap.yaml'], project.dir);
    expect(r).toEqual({ code: 0, stdout: 'formatted sensorboard.pinmap.yaml\n', stderr: '' });
    expect(project.read('sensorboard.pinmap.yaml')).toBe(text);
    expect((await cli(['fmt', 'sensorboard.pinmap.yaml'], project.dir)).stdout).toBe(
      'already in canonical order\n',
    );
  });
});
