import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cli, dataDir, tempProject } from './harness';

let project: ReturnType<typeof tempProject>;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.cleanup());

/** Zip of the stm32h7 pack laid out like the release asset (`stm32h7/pack.yaml`, `stm32h7/devices/...`). */
function packZip(path: string, mutate?: (name: string, bytes: Uint8Array) => Uint8Array): void {
  const packDir = join(dataDir, 'stm32h7');
  const entries: Zippable = { 'stm32h7/pack.yaml': readFileSync(join(packDir, 'pack.yaml')) };
  for (const f of readdirSync(join(packDir, 'devices'))) {
    const bytes = new Uint8Array(readFileSync(join(packDir, 'devices', f)));
    entries[`stm32h7/devices/${f}`] = mutate ? mutate(f, bytes) : bytes;
  }
  writeFileSync(path, zipSync(entries));
}

describe('pinmapr pack with zipped data packs (release assets)', () => {
  it('adds and verifies from a zip file and from a folder of zips', async () => {
    rmSync(join(project.dir, '.pinmapr'), { recursive: true });
    packZip(join(project.dir, 'stm32h7.zip'));
    const add = await cli(['pack', 'add', 'STM32H743ZITx', '--from', 'stm32h7.zip'], project.dir);
    expect(add.code).toBe(0);
    expect(add.stdout).toContain('added STM32H743ZITx from stm32h7@2026.12.0');
    expect((await cli(['validate', 'sensorboard.pinmap.yaml'], project.dir)).code).toBe(0);
    expect((await cli(['pack', 'verify', '--from', '.'], project.dir)).code).toBe(0);
  });

  it('rejects a zip whose device file does not match pack.yaml', async () => {
    rmSync(join(project.dir, '.pinmapr'), { recursive: true });
    packZip(join(project.dir, 'bad.zip'), (_, bytes) => new Uint8Array([...bytes, 0x0a]));
    const r = await cli(['pack', 'add', 'STM32H743ZITx', '--from', 'bad.zip'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('the pack is corrupt');
  });

  it('reports a file that is not a zip', async () => {
    writeFileSync(join(project.dir, 'broken.zip'), 'not a zip');
    const r = await cli(['pack', 'add', 'STM32H743ZITx', '--from', 'broken.zip'], project.dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('is not a valid zip file');
  });
});
