import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { contracts, stableStringify, toJsonSchema, type Device } from '@pinmapr/model';
import { expectGolden, fixtures, repoRoot } from '../../../test/helpers/golden';
import {
  applyPatches,
  buildDevice,
  checkPatch,
  expandRefName,
  normalizePinName,
  parseGpioModesXml,
  parseMcuXml,
  PatchError,
  signalPeripheral,
  type DevicePatch,
} from '../src/index';
import { diffPack, importPack } from '../scripts/import-stm32';

const stmDir = join(fixtures, 'stm32');
const mcu = parseMcuXml(readFileSync(join(stmDir, 'STM32TEST(G-I)Tx.xml'), 'utf8'));
const afs = parseGpioModesXml(readFileSync(join(stmDir, 'GPIO-test_Modes.xml'), 'utf8'));
const build = (part = 'STM32TESTGTx') =>
  buildDevice(mcu, afs, { part, commit: 'c0ffee', files: ['mcu/STM32TEST(G-I)Tx.xml'] });

describe('pin names', () => {
  it.each([
    ['PC14-OSC32_IN (OSC32_IN)', 'PC14'],
    ['PA13 (JTMS/SWDIO)', 'PA13'],
    ['PH0-OSC_IN (PH0)', 'PH0'],
    ['PC2_C', 'PC2_C'],
    ['PB12', 'PB12'],
    ['VREF+', 'VREF+'],
    ['VDD', 'VDD'],
  ])('%s → %s', (raw, expected) => expect(normalizePinName(raw)).toBe(expected));

  it('expands part ranges', () => {
    expect(expandRefName('STM32H743A(G-I)Ix')).toEqual(['STM32H743AGIx', 'STM32H743AIIx']);
    expect(expandRefName('STM32H743ZITx')).toEqual(['STM32H743ZITx']);
  });

  it('finds the peripheral instance of a signal', () => {
    const inst = ['USART1', 'USB_OTG_FS', 'I2C1', 'ADC1', 'TIM1', 'TIM16'];
    expect(signalPeripheral('USART1_TX', inst)).toBe('USART1');
    expect(signalPeripheral('TIM16_CH1', inst)).toBe('TIM16');
    expect(signalPeripheral('USB_OTG_FS_VBUS', inst)).toBe('USB_OTG_FS');
    expect(signalPeripheral('DEBUG_JTMS-SWDIO', inst)).toBe('DEBUG');
  });
});

describe('STM32 importer', () => {
  it('parses AF macros into numbers', () => {
    expect(afs.get('PA9')?.get('USART1_TX')).toBe(7);
    expect(afs.get('PA9')?.get('TIM1_CH2')).toBe(1);
  });

  it('classifies signals', () => {
    const device = build();
    const pa9 = device.pins.find((p) => p.name === 'PA9')!;
    expect(pa9.signals.find((s) => s.name === 'USART1_TX')).toEqual({
      name: 'USART1_TX',
      kind: 'af',
      af: 7,
      peripheral: 'USART1',
    });
    expect(pa9.signals.find((s) => s.name === 'USB_OTG_FS_VBUS')?.kind).toBe('system');
    expect(pa9.signals.at(-1)?.kind).toBe('gpio');
    const pc0 = device.pins.find((p) => p.name === 'PC0')!;
    expect(pc0.signals.find((s) => s.name === 'ADC1_INP10')?.kind).toBe('analog');
    const pc14 = device.pins.find((p) => p.name === 'PC14')!;
    expect(pc14).toMatchObject({ label: 'PC14-OSC32_IN (OSC32_IN)', port: 'C', index: 14 });
    expect(device.pins.find((p) => p.name === 'PC2_C')).toMatchObject({ port: 'C', index: 2 });
    expect(device.pins.find((p) => p.name === 'VDD')).toMatchObject({ type: 'power', signals: [] });
  });

  it('matches the golden output', () => {
    expectGolden(join(stmDir, 'expected', 'STM32TESTGTx.json'), stableStringify(build()));
  });

  it('is deterministic', () => {
    expect(stableStringify(build())).toBe(stableStringify(build()));
  });
});

describe('patches', () => {
  const patch: DevicePatch = {
    id: 'test',
    appliesTo: ['STM32TEST*'],
    source: { document: 'DS0', revision: '1' },
    pins: {
      PA9: { ioStructure: 'FT_u', page: 1 },
      PA4: { ioStructure: 'TT_a', page: 2 },
      PZ1: { ioStructure: 'FT', page: 3 },
    },
    signals: [{ op: 'add', pin: 'PA9', signal: 'FOO_BAR', af: 3, page: 4 }],
    peripherals: { USART: { requires: [['TX', 'RX']], page: 5 } },
  };

  it('applies traits, signal fixes and rules', () => {
    const device = applyPatches(build(), [patch]);
    const pa9 = device.pins.find((p) => p.name === 'PA9')!;
    expect(pa9.traits).toEqual({ ioStructure: 'FT_u', fiveVoltTolerant: true });
    expect(device.pins.find((p) => p.name === 'PA4')!.traits?.fiveVoltTolerant).toBe(false);
    expect(pa9.signals.find((s) => s.name === 'FOO_BAR')).toMatchObject({ kind: 'af', af: 3 });
    expect(device.peripherals['USART1']?.requires).toEqual([['TX', 'RX']]);
    expect(device.source.patches).toEqual(['test']);
  });

  it('skips devices it does not apply to', () => {
    expect(applyPatches(build(), [{ ...patch, appliesTo: ['STM32F4*'] }]).source.patches).toEqual([]);
  });

  it('fails loudly on obsolete fixes', () => {
    const obsolete = {
      ...patch,
      signals: [{ op: 'add' as const, pin: 'PA9', signal: 'USART1_TX', af: 7, page: 1 }],
    };
    expect(() => applyPatches(build(), [obsolete])).toThrow(PatchError);
  });

  it('requires a page reference on every entry', () => {
    expect(() => checkPatch({ ...patch, pins: { PA9: { ioStructure: 'FT' } } }, 'x.yaml')).toThrow(/page/);
    expect(() => checkPatch({ ...patch, source: { document: 'DS0' } }, 'x.yaml')).toThrow(/revision/);
  });
});

const packDir = join(repoRoot, 'data', 'stm32h7');
const sourcesPresent = existsSync(join(repoRoot, 'sources', 'STM32_open_pin_data', 'mcu'));

describe('stm32h7 pack', () => {
  const devices = readdirSync(join(packDir, 'devices')).map(
    (f) => JSON.parse(readFileSync(join(packDir, 'devices', f), 'utf8')) as Device,
  );

  it.runIf(sourcesPresent)('is byte-identical to a fresh import', () => {
    expect(diffPack(packDir, importPack(packDir))).toEqual([]);
  });

  it('validates against device-1 and pack-1', () => {
    const ajv = new Ajv({ allErrors: true, strict: false });
    const validateDevice = ajv.compile(toJsonSchema('device-1', contracts['device-1']!));
    for (const device of devices) expect(validateDevice(device), device.part).toBe(true);
    const validatePack = ajv.compile(toJsonSchema('pack-1', contracts['pack-1']!));
    expect(validatePack(parse(readFileSync(join(packDir, 'pack.yaml'), 'utf8')))).toBe(true);
  });

  it('has curated traits for every GPIO', () => {
    for (const device of devices) {
      const missing = device.pins.filter((p) => p.type === 'io' && p.traits?.ioStructure === undefined);
      expect(
        missing.map((p) => p.name),
        device.part,
      ).toEqual([]);
    }
  });

  it('keeps the ST notice in pack.yaml', () => {
    expect(readFileSync(join(packDir, 'pack.yaml'), 'utf8')).toContain(
      'Copyright (c) 2020, STMicroelectronics',
    );
  });

  // Spot check against DS12110 Rev 11, Table 10 "Alternate functions" (pages 89-94).
  const spot: [pin: string, signal: string, af: number][] = [
    ['PA5', 'SPI1_SCK', 5],
    ['PA5', 'TIM2_CH1', 1],
    ['PA6', 'SPI1_MISO', 5],
    ['PA6', 'TIM13_CH1', 9],
    ['PA9', 'USART1_TX', 7],
    ['PA9', 'LPUART1_TX', 3],
    ['PA9', 'ETH_TX_ER', 11],
    ['PA10', 'USART1_RX', 7],
    ['PA10', 'OTG_FS_ID', 10],
    ['PB8', 'I2C1_SCL', 4],
    ['PB8', 'FDCAN1_RX', 9],
    ['PB9', 'I2C1_SDA', 4],
    ['PB9', 'SPI2_NSS', 5],
    ['PD0', 'FDCAN1_RX', 9],
    ['PD1', 'FDCAN1_TX', 9],
    ['PD7', 'SPI1_MOSI', 5],
    ['PD7', 'FMC_NE1', 12],
    ['PE3', 'TIM15_BKIN', 4],
    ['PE3', 'FMC_A19', 12],
  ];
  it.each(spot)('STM32H743ZITx %s %s is AF%i (datasheet)', (pin, signal, af) => {
    const device = devices.find((d) => d.part === 'STM32H743ZITx')!;
    const s = device.pins.find((p) => p.name === pin)!.signals.find((x) => x.name.endsWith(signal));
    expect(s?.af).toBe(af);
  });
});
