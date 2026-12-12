import { describe, expect, it } from 'vitest';
import { hashInputs, sha256Hex } from '../src/index';

describe('hash', () => {
  it('computes sha256 of strings as UTF-8', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('Knörle')).toBe(sha256Hex(new TextEncoder().encode('Knörle')));
  });

  it('hashes inputs independent of key order', () => {
    expect(hashInputs({ a: '1', b: '2' })).toBe(hashInputs({ b: '2', a: '1' }));
    expect(hashInputs({ a: '12', b: '' })).not.toBe(hashInputs({ a: '1', b: '2' }));
  });
});

describe('newBoardText', () => {
  it('is a valid board without diagnostics', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { integrityOf, newBoardText, validateBoard } = await import('../src/index');
    const deviceText = readFileSync(
      join(import.meta.dirname, '../../../examples/sensorboard/.pinmapr/devices/STM32H743ZITx.json'),
      'utf8',
    );
    const boardText = newBoardText({
      name: 'new-board',
      part: 'STM32H743ZITx',
      pack: 'stm32h7@2026.12.0',
      integrity: integrityOf(deviceText),
      designator: 'U1',
    });
    expect(validateBoard({ boardText, boardFile: 'b', deviceText }).diagnostics).toEqual([]);
  });
});
