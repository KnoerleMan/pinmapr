import { isGpioFunction, type ResolvedSignal, type ValidationResult } from '@pinmapr/core';
import type { DevicePin } from '@pinmapr/model';

export const TODO = 'TODO';

/** Who uses or reserves each pin, for completion, hover and quick fixes. */
export class BoardInfo {
  readonly usedBy = new Map<string, ResolvedSignal[]>();
  readonly reserved: Record<string, string>;

  constructor(readonly result: ValidationResult) {
    for (const s of result.signals) {
      if (!s.pinName || s.pinName === TODO) continue;
      const list = this.usedBy.get(s.pinName) ?? [];
      list.push(s);
      this.usedBy.set(s.pinName, list);
    }
    this.reserved = result.loaded.board?.reserved ?? {};
  }

  signal(group: string | undefined, name: string | undefined): ResolvedSignal | undefined {
    return this.result.signals.find((s) => s.group === group && s.name === name);
  }

  signalById(id: string | undefined): ResolvedSignal | undefined {
    return this.result.signals.find((s) => s.id === id);
  }

  /** The pin offers `fn` (a device signal or a GPIO mode). */
  offers(pin: DevicePin, fn: string): boolean {
    const index = this.result.index;
    if (!index || !fn || fn === TODO) return false;
    return isGpioFunction(fn) ? index.functionsOf(pin).includes(fn) : !!index.signal(pin, fn);
  }

  /** Free means: not used by another signal and not reserved. */
  isFree(pin: string, except?: ResolvedSignal): boolean {
    const users = (this.usedBy.get(pin) ?? []).filter((s) => s !== except);
    return users.length === 0 && this.reserved[pin] === undefined;
  }

  /** Pins offering `fn`, free ones first (device order within each block). */
  pinsFor(fn: string, except?: ResolvedSignal): { free: string[]; used: string[] } {
    const index = this.result.index;
    const free: string[] = [];
    const used: string[] = [];
    if (!index) return { free, used };
    for (const pin of index.device.pins) {
      if (pin.type !== 'io' || !this.offers(pin, fn)) continue;
      (this.isFree(pin.name, except) ? free : used).push(pin.name);
    }
    return { free, used };
  }

  status(pin: string, except?: ResolvedSignal): string {
    const users = (this.usedBy.get(pin) ?? []).filter((s) => s !== except);
    if (users.length) return `used by ${users.map((s) => s.id).join(', ')}`;
    if (this.reserved[pin] !== undefined) return `reserved: ${this.reserved[pin]}`;
    return 'free';
  }
}

/** `AF7`, `analog`, `GPIO`... for a function on a pin. */
export function functionDetail(pin: DevicePin, fn: string): string {
  if (isGpioFunction(fn)) return 'GPIO mode';
  const s = pin.signals.find((x) => x.name === fn);
  if (!s) return '';
  if (s.kind === 'af') return `AF${s.af}`;
  return s.kind;
}
