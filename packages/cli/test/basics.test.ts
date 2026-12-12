import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import { parse } from 'yaml';
import { contracts, toJsonSchema } from '@pinmapr/model';
import { expectGolden, fixtures } from '../../../test/helpers/golden';
import { cli, dataDir, tempProject } from './harness';

let project: ReturnType<typeof tempProject>;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.cleanup());

describe('pinmapr validate', () => {
  it('accepts the example board', async () => {
    const r = await cli(['validate', 'sensorboard.pinmap.yaml'], project.dir);
    expect(r).toEqual({ code: 0, stdout: 'sensorboard.pinmap.yaml: OK\n', stderr: '' });
  });

  it.each(['text', 'json', 'junit', 'sarif'])('reports the broken board as %s', async (format) => {
    const r = await cli(['validate', 'broken.pinmap.yaml', '--format', format], project.dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toBe('');
    // The version differs between source (dev) and builds; keep goldens stable.
    const stable = r.stdout.replace(
      /"version": "(dev|\d+\.\d+\.\d+[^"]*)",\n(\s+)"informationUri"/,
      '"version": "<version>",\n$2"informationUri"',
    );
    expectGolden(
      join(
        fixtures,
        'cli',
        `validate-broken.${format === 'junit' ? 'xml' : format === 'text' ? 'txt' : `${format}`}`,
      ),
      stable,
    );
  });

  it('validates several boards and writes a report file', async () => {
    const r = await cli(
      ['validate', 'sensorboard.pinmap.yaml', 'broken.pinmap.yaml', '-f', 'json', '-o', 'out/report.json'],
      project.dir,
    );
    expect(r.code).toBe(1);
    const report = JSON.parse(project.read('out/report.json')) as {
      files: { file: string }[];
      errors: number;
    };
    expect(report.files.map((f) => f.file)).toEqual(['sensorboard.pinmap.yaml', 'broken.pinmap.yaml']);
    expect(report.errors).toBe(7);
  });

  it('without arguments validates every board below the current directory', async () => {
    mkdirSync(join(project.dir, 'sub'), { recursive: true });
    project.write('sub/second.pinmap.yaml', project.read('sensorboard.pinmap.yaml'));
    mkdirSync(join(project.dir, 'node_modules', 'x'), { recursive: true });
    project.write('node_modules/x/skip.pinmap.yaml', 'not: a board');
    const r = await cli(['validate', '-f', 'json'], project.dir);
    const report = JSON.parse(r.stdout) as { files: { file: string }[] };
    expect(report.files.map((f) => f.file)).toEqual([
      'broken.pinmap.yaml',
      'sensorboard.pinmap.yaml',
      'sub/second.pinmap.yaml',
    ]);
    mkdirSync(join(project.dir, 'empty'));
    const empty = await cli(['validate'], join(project.dir, 'empty'));
    expect(empty.code).toBe(2);
    expect(empty.stderr).toContain('No *.pinmap.yaml');
  });

  it('--strict fails on warnings', async () => {
    project.write(
      'warn.pinmap.yaml',
      project.read('sensorboard.pinmap.yaml').replace('rx: { pin: PA10', 'Rx: { pin: PA10'),
    );
    expect((await cli(['validate', 'warn.pinmap.yaml'], project.dir)).code).toBe(0);
    expect((await cli(['validate', 'warn.pinmap.yaml', '--strict'], project.dir)).code).toBe(1);
  });

  it('uses pinmapr.config.yaml from the project root', async () => {
    project.write('pinmapr.config.yaml', 'rules:\n  pin-conflict: warning\n  reserved-used: off\n');
    const r = await cli(['validate', 'broken.pinmap.yaml'], project.dir);
    expect(r.stdout).not.toContain('reserved-used');
    expect(r.stdout).toContain('warning [pin-conflict]');
  });

  it('reports a missing device file', async () => {
    rmSync(join(project.dir, '.pinmapr'), { recursive: true });
    const r = await cli(['validate', 'sensorboard.pinmap.yaml'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('[device-missing] Device file .pinmapr/devices/STM32H743ZITx.json not found');
  });

  it('exits 2 on usage errors', async () => {
    expect((await cli(['validate', 'missing.pinmap.yaml'], project.dir)).code).toBe(2);
    expect((await cli(['validate', 'sensorboard.pinmap.yaml', '-f', 'xml'], project.dir)).code).toBe(2);
    expect((await cli(['frobnicate'], project.dir)).code).toBe(2);
  });

  it('prints help and version', async () => {
    const help = await cli(['--help'], project.dir);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('validate');
    expect((await cli(['--version'], project.dir)).stdout).toMatch(/^(dev|\d+\.\d+\.\d+)\n$/);
  });
});

describe('pinmapr pack', () => {
  it('adds a device and updates the board', async () => {
    rmSync(join(project.dir, '.pinmapr'), { recursive: true });
    project.write(
      'sensorboard.pinmap.yaml',
      project.read('sensorboard.pinmap.yaml').replace(/ {2}integrity: .*\n/, ''),
    );
    const r = await cli(
      ['pack', 'add', 'stm32h743zitx', '--from', dataDir, '--board', 'sensorboard.pinmap.yaml'],
      project.dir,
    );
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('added STM32H743ZITx from stm32h7@2026.12.0');
    expect(existsSync(join(project.dir, '.pinmapr', 'devices', 'STM32H743ZITx.json'))).toBe(true);
    expect(project.read('sensorboard.pinmap.yaml')).toContain('integrity: sha256:');
    expect((await cli(['validate', 'sensorboard.pinmap.yaml'], project.dir)).code).toBe(0);
  });

  it('reads the pack location from PINMAPR_DATA', async () => {
    const r = await cli(['pack', 'add', 'STM32H743VITx'], project.dir, {
      PINMAPR_DATA: join(dataDir, 'stm32h7'),
    });
    expect(r.code).toBe(0);
    expect(existsSync(join(project.dir, '.pinmapr', 'devices', 'STM32H743VITx.json'))).toBe(true);
  });

  it('fails for unknown parts and without a pack location', async () => {
    expect((await cli(['pack', 'add', 'STM32F407VGTx', '--from', dataDir], project.dir)).code).toBe(1);
    expect((await cli(['pack', 'add', 'STM32H743ZITx'], project.dir)).code).toBe(2);
  });

  it('verifies vendored files and detects tampering', async () => {
    const ok = await cli(
      ['pack', 'verify', '--from', dataDir, '--board', 'sensorboard.pinmap.yaml'],
      project.dir,
    );
    expect(ok.code).toBe(0);
    const path = '.pinmapr/devices/STM32H743ZITx.json';
    project.write(path, project.read(path).replace('"LQFP144"', '"LQFP145"'));
    const bad = await cli(
      ['pack', 'verify', '--from', dataDir, '--board', 'sensorboard.pinmap.yaml'],
      project.dir,
    );
    expect(bad.code).toBe(1);
    expect(bad.stdout).toContain('FAIL STM32H743ZITx.json: differs from the data pack');
    expect(bad.stdout).toContain(
      'FAIL sensorboard.pinmap.yaml: .pinmapr/devices/STM32H743ZITx.json does not match device.integrity',
    );
  });
});

describe('pinmapr schema', () => {
  it('writes a device-specific schema that validates the example and rejects wrong pins', async () => {
    const r = await cli(
      ['schema', 'sensorboard.pinmap.yaml', '-o', '.pinmapr/schema/sensorboard.schema.json'],
      project.dir,
    );
    expect(r.code).toBe(0);
    const schema = JSON.parse(project.read('.pinmapr/schema/sensorboard.schema.json')) as object;
    const validate = new Ajv({ strict: false, allErrors: true }).compile(schema);
    const board = parse(project.read('sensorboard.pinmap.yaml')) as {
      groups: Record<string, { signals: Record<string, { pin: string }> }>;
    };
    expect(validate(board), JSON.stringify(validate.errors)).toBe(true);
    board.groups['debug_uart']!.signals['tx']!.pin = 'PB2';
    expect(validate(board)).toBe(false);
  });
});

describe('pinmapr export', () => {
  it('writes a context that matches context-1', async () => {
    const r = await cli(['export', 'sensorboard.pinmap.yaml'], project.dir);
    expect(r.code).toBe(0);
    const context = JSON.parse(r.stdout) as { signals: { id: string; af: number | null }[] };
    const validate = new Ajv({ strict: false }).compile(toJsonSchema('context-1', contracts['context-1']!));
    expect(validate(context), JSON.stringify(validate.errors)).toBe(true);
    expect(context.signals.find((s) => s.id === 'debug_uart.tx')?.af).toBe(7);
    expectGolden(join(fixtures, 'cli', 'export-sensorboard.json'), r.stdout);
  });

  it('writes YAML', async () => {
    const r = await cli(['export', 'sensorboard.pinmap.yaml', '-f', 'yaml', '-o', 'ctx.yaml'], project.dir);
    expect(r.code).toBe(0);
    expect((parse(project.read('ctx.yaml')) as { schema: string }).schema).toBe('pinmapr-context/1');
  });

  it('refuses a board with errors', async () => {
    const r = await cli(['export', 'broken.pinmap.yaml'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('has 7 error(s)');
  });
});

// Keep the output directory clean when the tests ran with UPDATE_GOLDEN.
mkdirSync(join(fixtures, 'cli'), { recursive: true });
