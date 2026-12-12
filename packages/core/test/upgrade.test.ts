import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Device } from '@pinmapr/model';
import { stableStringify } from '@pinmapr/model';
import { compareVersions, deviceDiff, formatImpacts, integrityOf, upgradeImpact } from '../src/index';

const dir = join(import.meta.dirname, '../../../examples/sensorboard');
const boardText = readFileSync(join(dir, 'sensorboard.pinmap.yaml'), 'utf8');
const deviceText = readFileSync(join(dir, '.pinmapr/devices/STM32H743ZITx.json'), 'utf8');
const device = JSON.parse(deviceText) as Device;

/** A "new pack version" where PA9 lost USART1_TX and PB8 changed AF. */
function changedDevice(): string {
  const d = structuredClone(device);
  const pa9 = d.pins.find((p) => p.name === 'PA9')!;
  pa9.signals = pa9.signals.filter((s) => s.name !== 'USART1_TX');
  const pb8 = d.pins.find((p) => p.name === 'PB8')!;
  pb8.signals.find((s) => s.name === 'I2C1_SCL')!.af = 6;
  return stableStringify(d);
}

describe('upgrade', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('2026.12.0', '2026.9.3')).toBeGreaterThan(0);
    expect(compareVersions('2026.12.0', '2026.12.0')).toBe(0);
    expect(compareVersions('2026.12.0', '2026.12.10')).toBeLessThan(0);
  });

  it('diffs device files per pin', () => {
    const changes = deviceDiff(device, JSON.parse(changedDevice()) as Device);
    expect(changes).toEqual([
      { pin: 'PA9', added: [], removed: ['USART1_TX'], af: [], traits: false },
      { pin: 'PB8', added: [], removed: [], af: [{ signal: 'I2C1_SCL', from: 4, to: 6 }], traits: false },
    ]);
  });

  it('reports new findings, used pin changes and the updated board text', () => {
    const newText = changedDevice();
    const impact = upgradeImpact({
      boardText,
      boardFile: 'sensorboard.pinmap.yaml',
      oldDeviceText: deviceText,
      newDeviceText: newText,
      newPack: 'stm32h7@2027.01.0',
    });
    expect(impact.from).toBe('stm32h7@2026.12.0');
    expect(impact.newDiagnostics.map((d) => `${d.rule} ${d.signal}`)).toEqual([
      'signal-unavailable debug_uart.tx',
    ]);
    expect(impact.usedPinChanges.map((c) => c.pin)).toEqual(['PA9', 'PB8']);
    expect(impact.updatedText).toContain('pack: stm32h7@2027.01.0');
    expect(impact.updatedText).toContain(`integrity: ${integrityOf(newText)}`);
    const report = formatImpacts([impact]);
    expect(report).toContain('stm32h7@2026.12.0 → stm32h7@2027.01.0');
    expect(report).toContain('| PB8 |  |  | I2C1_SCL 4→6 |  |');
  });

  it('an identical device has no effect', () => {
    const impact = upgradeImpact({
      boardText,
      boardFile: 'b',
      oldDeviceText: deviceText,
      newDeviceText: deviceText,
      newPack: 'stm32h7@2026.12.0',
    });
    expect(impact.newDiagnostics).toEqual([]);
    expect(formatImpacts([impact])).toContain('No effect on this board.');
  });
});
