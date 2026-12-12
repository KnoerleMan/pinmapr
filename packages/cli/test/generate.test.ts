import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cli, tempProject } from './harness';

let project: ReturnType<typeof tempProject>;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.cleanup());

describe('pinmapr generate', () => {
  it('--check passes on the committed example output', async () => {
    const r = await cli(['generate', '--check'], project.dir);
    expect(r.stdout).toBe(
      'up to date  generated/pins.hpp\nup to date  generated/pins.h\nup to date  generated/pinout.md\n',
    );
    expect(r.code).toBe(0);
  });

  it('--check fails after a board change and passes after regeneration', async () => {
    project.write(
      'sensorboard.pinmap.yaml',
      project.read('sensorboard.pinmap.yaml').replace('pin: PE2,', 'pin: PE4,'),
    );
    const stale = await cli(['generate', '--check'], project.dir);
    expect(stale.code).toBe(1);
    expect(stale.stdout).toContain('OUT OF DATE generated/pins.hpp');
    expect(project.read('generated/pins.hpp')).not.toContain('PE4');
    expect((await cli(['generate'], project.dir)).code).toBe(0);
    expect(project.read('generated/pins.hpp')).toContain('using PE4 = mcal::gpio::OutputPin<GPIOE, 4');
    expect((await cli(['generate', '--check'], project.dir)).code).toBe(0);
  });

  it('--check fails after a comment-only change (the hash covers all inputs)', async () => {
    project.write('sensorboard.pinmap.yaml', project.read('sensorboard.pinmap.yaml') + '# new comment\n');
    expect((await cli(['generate', '--check'], project.dir)).code).toBe(1);
  });

  it('--check fails after a template or option change', async () => {
    expect((await cli(['codegen', 'eject', 'cpp-header'], project.dir)).code).toBe(0);
    project.write(
      'pinmapr.codegen.yaml',
      project
        .read('pinmapr.codegen.yaml')
        .replace('template: cpp-header', 'template: templates/cpp-header.liquid'),
    );
    // Same template text, different source: the hash input is the template text, so nothing changes.
    expect((await cli(['generate', '--check'], project.dir)).code).toBe(0);
    project.write(
      'templates/cpp-header.liquid',
      project.read('templates/cpp-header.liquid').replace('// Logical names', '// Aliases'),
    );
    expect((await cli(['generate', '--check'], project.dir)).code).toBe(1);
    expect((await cli(['generate'], project.dir)).code).toBe(0);
    expect(project.read('generated/pins.hpp')).toContain('// Aliases');
    project.write(
      'pinmapr.codegen.yaml',
      project
        .read('pinmapr.codegen.yaml')
        .replace('output: generated/pins.hpp', 'output: generated/pins.hpp\n    options: { namespace: hw }'),
    );
    expect((await cli(['generate', '--check'], project.dir)).code).toBe(1);
    expect((await cli(['generate'], project.dir)).code).toBe(0);
    expect(project.read('generated/pins.hpp')).toContain('namespace hw {');
  });

  it('refuses to generate from a board with errors', async () => {
    project.write(
      'sensorboard.pinmap.yaml',
      project.read('sensorboard.pinmap.yaml').replace('pin: PE2,', 'pin: PE1,'),
    );
    const r = await cli(['generate'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('[pin-conflict]');
    expect(r.stderr).toContain('nothing generated');
  });

  it('reports configuration problems as usage errors', async () => {
    project.write(
      'bad.codegen.yaml',
      'board: sensorboard.pinmap.yaml\ngenerators:\n  - { template: nope, output: x.h }\n',
    );
    const r = await cli(['generate', '-c', 'bad.codegen.yaml'], project.dir);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("template 'nope' is neither built-in");
    expect((await cli(['generate', '-c', 'missing.yaml'], project.dir)).code).toBe(2);
  });

  it('reports a failing external command', async () => {
    project.write(
      'fail.codegen.yaml',
      'board: sensorboard.pinmap.yaml\ngenerators:\n  - { command: "exit 3", output: x.h }\n',
    );
    const r = await cli(['generate', '-c', 'fail.codegen.yaml'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('command failed (exit 3)');
  });

  const python = spawnSync('python3', ['-c', 'import jinja2'], { encoding: 'utf8' }).status === 0;
  const cmake = spawnSync('cmake', ['--version']).status === 0;
  it.runIf(python && cmake)('runs the example external generators (Python + Jinja2, CMake)', async () => {
    const check = await cli(['generate', '-c', 'pinmapr.codegen.external.yaml', '--check'], project.dir);
    expect(check.stderr).toBe('');
    expect(check.stdout).toBe(
      'up to date  generated/external/pins_table.h\nup to date  generated/external/pins.cmake\n',
    );
    project.write(
      'sensorboard.pinmap.yaml',
      project.read('sensorboard.pinmap.yaml').replace('pin: PE2,', 'pin: PE4,'),
    );
    expect(
      (await cli(['generate', '-c', 'pinmapr.codegen.external.yaml', '--check'], project.dir)).code,
    ).toBe(1);
    expect((await cli(['generate', '-c', 'pinmapr.codegen.external.yaml'], project.dir)).code).toBe(0);
    expect(project.read('generated/external/pins.cmake')).toContain('set(PINMAPR_UI_LED_ERROR_PIN PE4)');
  });
});

describe('pinmapr codegen eject', () => {
  it('copies a built-in template and refuses to overwrite', async () => {
    const r = await cli(['codegen', 'eject', 'c-defines', '-o', 'tpl/defines.liquid'], project.dir);
    expect(r.code).toBe(0);
    expect(project.read('tpl/defines.liquid')).toContain('pinmapr-options');
    expect((await cli(['codegen', 'eject', 'c-defines', '-o', 'tpl/defines.liquid'], project.dir)).code).toBe(
      1,
    );
    expect(
      (await cli(['codegen', 'eject', 'c-defines', '-o', 'tpl/defines.liquid', '--force'], project.dir)).code,
    ).toBe(0);
    expect((await cli(['codegen', 'eject', 'nope'], project.dir)).code).toBe(2);
    rmSync(join(project.dir, 'tpl'), { recursive: true });
    expect(existsSync(join(project.dir, 'tpl'))).toBe(false);
  });
});
