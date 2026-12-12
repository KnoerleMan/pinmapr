import type { Device, DeviceSignal } from '@pinmapr/model';
import { compareSignals } from './stm32/parse';

/**
 * A reviewed patch on top of imported device data. Patches live in `data/<pack>/patches/*.yaml`,
 * are applied on every import and therefore survive re-imports.
 */
export interface DevicePatch {
  id: string;
  description?: string;
  /** Glob-like part patterns (`*` wildcard), e.g. `STM32H743*`. */
  appliesTo: string[];
  source: { document: string; revision: string; title?: string; section?: string };
  /** Curated pin traits. Every entry carries the page of the source document. */
  pins?: Record<string, { ioStructure?: string; fiveVoltTolerant?: boolean; note?: string; page: number }>;
  /** Signal fixes. */
  signals?: {
    op: 'add' | 'remove';
    pin: string;
    signal: string;
    kind?: DeviceSignal['kind'];
    af?: number;
    peripheral?: string;
    page: number;
  }[];
  /** Routing rules per peripheral type. */
  peripherals?: Record<string, { requires: string[][]; page: number }>;
}

export class PatchError extends Error {}

export function patchApplies(patch: DevicePatch, part: string): boolean {
  return patch.appliesTo.some((pattern) =>
    new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(part),
  );
}

/** Validate the shape of a parsed patch file; throws PatchError with a readable message. */
export function checkPatch(raw: unknown, file: string): DevicePatch {
  const fail = (msg: string): never => {
    throw new PatchError(`${file}: ${msg}`);
  };
  if (!raw || typeof raw !== 'object') fail('not a mapping');
  const p = raw as DevicePatch;
  if (typeof p.id !== 'string' || !p.id) fail('missing id');
  if (!Array.isArray(p.appliesTo) || p.appliesTo.length === 0) fail('missing appliesTo');
  if (!p.source || !p.source.document || !p.source.revision) fail('source needs document and revision');
  for (const [pin, entry] of Object.entries(p.pins ?? {})) {
    if (typeof entry.page !== 'number') fail(`pins.${pin}: missing page reference`);
  }
  for (const [i, entry] of (p.signals ?? []).entries()) {
    if (typeof entry.page !== 'number') fail(`signals[${i}]: missing page reference`);
    if (entry.op !== 'add' && entry.op !== 'remove') fail(`signals[${i}]: op must be add or remove`);
  }
  for (const [type, entry] of Object.entries(p.peripherals ?? {})) {
    if (typeof entry.page !== 'number') fail(`peripherals.${type}: missing page reference`);
  }
  return p;
}

/** Apply patches in order (only those whose `appliesTo` matches). Mutates and returns the device. */
export function applyPatches(device: Device, patches: DevicePatch[]): Device {
  for (const patch of patches) {
    if (!patchApplies(patch, device.part)) continue;
    const byName = new Map(device.pins.map((p) => [p.name, p]));

    for (const [name, entry] of Object.entries(patch.pins ?? {})) {
      const pin = byName.get(name);
      if (!pin) continue; // pin not bonded in this package
      const traits = { ...pin.traits };
      if (entry.ioStructure !== undefined) {
        traits.ioStructure = entry.ioStructure;
        traits.fiveVoltTolerant = entry.fiveVoltTolerant ?? entry.ioStructure.startsWith('FT');
      } else if (entry.fiveVoltTolerant !== undefined) {
        traits.fiveVoltTolerant = entry.fiveVoltTolerant;
      }
      if (entry.note) traits.notes = [...(traits.notes ?? []), entry.note];
      pin.traits = traits;
    }

    for (const fix of patch.signals ?? []) {
      const pin = byName.get(fix.pin);
      if (!pin) continue;
      if (fix.op === 'remove') {
        const before = pin.signals.length;
        pin.signals = pin.signals.filter((s) => s.name !== fix.signal);
        if (pin.signals.length === before) {
          throw new PatchError(`${patch.id}: ${fix.pin} has no signal ${fix.signal} to remove`);
        }
      } else {
        if (pin.signals.some((s) => s.name === fix.signal)) {
          throw new PatchError(`${patch.id}: ${fix.pin} already has ${fix.signal}; the patch is obsolete`);
        }
        const signal: DeviceSignal = {
          name: fix.signal,
          kind: fix.kind ?? (fix.af !== undefined ? 'af' : 'system'),
        };
        if (fix.af !== undefined) signal.af = fix.af;
        signal.peripheral = fix.peripheral ?? fix.signal.split('_')[0]!;
        pin.signals.push(signal);
        pin.signals.sort(compareSignals);
        if (!device.peripherals[signal.peripheral]) {
          device.peripherals[signal.peripheral] = { type: signal.peripheral.replace(/\d+$/, '') };
        }
      }
    }

    for (const [type, entry] of Object.entries(patch.peripherals ?? {})) {
      for (const rules of Object.values(device.peripherals)) {
        if (rules.type === type) rules.requires = entry.requires;
      }
    }

    device.source.patches.push(patch.id);
  }
  return device;
}
