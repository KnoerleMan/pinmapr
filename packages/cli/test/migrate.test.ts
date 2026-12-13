import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixtures, repoRoot } from '../../../test/helpers/golden';
import { cli, dataDir, tempProject } from './harness';

let project: ReturnType<typeof tempProject>;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.cleanup());

const csv = join(fixtures, 'csv', 'sensorboard-old.cp1252.csv');

describe('pinmapr import csv', () => {
  it('guesses a profile, imports into a valid board and writes the report', async () => {
    const init = await cli(['import', 'csv', csv, '--init-profile', 'old.profile.yaml'], project.dir);
    expect(init.code).toBe(0);
    expect(init.stdout).toContain('header row: 4');
    const r = await cli(
      [
        'import',
        'csv',
        csv,
        '--profile',
        'old.profile.yaml',
        '--device',
        'STM32H743ZITx',
        '--from',
        dataDir,
        '-o',
        'old.pinmap.yaml',
      ],
      project.dir,
    );
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('wrote old.pinmap.yaml (16 imported, 3 with TODO, 1 skipped, 0 filtered)');
    expect(r.stdout).toContain('old.pinmap.yaml: 0 errors, 5 warnings');
    expect(project.read('old.import-report.md')).toContain('| 22 | todo | ui.old_testpoint |');
    expect((await cli(['validate', 'old.pinmap.yaml'], project.dir)).code).toBe(0);
  });

  it('uses the reviewed example profile', async () => {
    const profile = join(repoRoot, 'examples', 'migration', 'excel-export.profile.yaml');
    const r = await cli(
      [
        'import',
        'csv',
        csv,
        '--profile',
        profile,
        '--device',
        'STM32H743ZITx',
        '--pack',
        'stm32h7@2026.12.0',
      ],
      project.dir,
    );
    expect(r.code).toBe(0);
    expect(project.read('sensorboard-old.pinmap.yaml')).toContain(
      'swdio: { pin: PA13, function: DEBUG_JTMS-SWDIO',
    );
    // Existing files are not overwritten without --force.
    expect(
      (
        await cli(
          [
            'import',
            'csv',
            csv,
            '--profile',
            profile,
            '--device',
            'STM32H743ZITx',
            '--pack',
            'stm32h7@2026.12.0',
          ],
          project.dir,
        )
      ).code,
    ).toBe(1);
  });

  it('needs a vendored device and a pack version', async () => {
    const profile = join(repoRoot, 'examples', 'migration', 'excel-export.profile.yaml');
    expect(
      (
        await cli(
          ['import', 'csv', csv, '--profile', profile, '--device', 'STM32H743VITx', '--pack', 'x@2026.01.0'],
          project.dir,
        )
      ).stderr,
    ).toContain('pinmapr pack add STM32H743VITx');
    expect(
      (await cli(['import', 'csv', csv, '--profile', profile, '--device', 'STM32H743ZITx'], project.dir))
        .code,
    ).toBe(2);
    expect((await cli(['import', 'csv', csv, '--device', 'STM32H743ZITx'], project.dir)).code).toBe(2);
  });
});

describe('pinmapr compare-header', () => {
  const old = join(fixtures, 'compare', 'old-pins.hpp');

  it('reports per-pin differences against the generated H743 header', async () => {
    const r = await cli(['compare-header', old, 'generated/pins.hpp'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stdout.replace(old, '<old>')).toBe(
      '~ PD14: level Level::Low -> Level::High\n- PF7: only in <old> (line 26)\n17 pins compared: 2 difference(s)\n',
    );
  });

  it('passes with reviewed differences', async () => {
    const r = await cli(
      ['compare-header', old, 'generated/pins.hpp', '--accept', join(fixtures, 'compare', 'accepted.yaml')],
      project.dir,
    );
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('17 pins compared: no differences (2 accepted)');
  });

  it('a header compared with itself has no differences', async () => {
    const r = await cli(['compare-header', 'generated/pins.hpp', 'generated/pins.hpp'], project.dir);
    expect(r).toMatchObject({ code: 0, stdout: '16 pins compared: no differences\n' });
  });

  it('fails on files without pin declarations', async () => {
    expect((await cli(['compare-header', 'generated/pins.h', 'generated/pins.h'], project.dir)).code).toBe(1);
  });
});
