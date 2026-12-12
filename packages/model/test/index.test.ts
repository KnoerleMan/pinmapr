import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { contracts, stableStringify, toJsonSchema } from '../src/index';

const root = join(import.meta.dirname, '..', '..', '..');
const ajv = new Ajv({ allErrors: true, strict: false });
const validator = (name: string) =>
  ajv.getSchema(`urn:pinmapr:schema:${name}`) ?? ajv.compile(toJsonSchema(name, contracts[name]!));

describe('contracts', () => {
  it('are valid JSON Schemas', () => {
    for (const name of Object.keys(contracts)) expect(() => validator(name)).not.toThrow();
  });

  it('validate the example board', () => {
    const board = parse(readFileSync(join(root, 'examples/sensorboard/sensorboard.pinmap.yaml'), 'utf8'));
    const validate = validator('board-1');
    expect(validate(board), JSON.stringify(validate.errors)).toBe(true);
  });

  it('validate the test device file', () => {
    const device = JSON.parse(readFileSync(join(root, 'test/fixtures/devices/TESTMCU.json'), 'utf8'));
    const validate = validator('device-1');
    expect(validate(device), JSON.stringify(validate.errors)).toBe(true);
  });

  it('reject a board with an unknown signal field', () => {
    const validate = validator('board-1');
    const board = {
      schema: 'pinmapr/board-1',
      board: { name: 'x' },
      device: { part: 'X', pack: 'x@2026.01.0' },
      groups: { g: { signals: { s: { pin: 'PA0', function: 'GPIO_Input', colour: 'red' } } } },
    };
    expect(validate(board)).toBe(false);
  });

  it('match the committed files in contracts/', () => {
    for (const [name, schema] of Object.entries(contracts)) {
      const committed = readFileSync(join(root, 'contracts', `${name}.schema.json`), 'utf8');
      expect(committed).toBe(stableStringify(toJsonSchema(name, schema)));
    }
  });
});

describe('stableStringify', () => {
  it('sorts keys recursively and drops undefined', () => {
    expect(stableStringify({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe(
      '{\n  "a": {\n    "d": [\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}\n',
    );
  });
});
