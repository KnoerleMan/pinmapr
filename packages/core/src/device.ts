import { Value } from '@sinclair/typebox/value';
import { Device, type DevicePin, type DeviceSignal } from '@pinmapr/model';
import { sha256Hex } from './hash';

/** Where `pack add` vendors device files, relative to the project root. */
export const DEVICE_DIR = '.pinmapr/devices';
export const devicePath = (part: string) => `${DEVICE_DIR}/${part}.json`;

export class DeviceError extends Error {}

/** Parse and validate a device file. Throws DeviceError with a readable message. */
export function parseDevice(text: string, file = 'device file'): Device {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new DeviceError(`${file}: invalid JSON (${(e as Error).message})`);
  }
  const first = Value.Errors(Device, raw).First();
  if (first)
    throw new DeviceError(`${file}: not a pinmapr/device-1 file (${first.path || '/'}: ${first.message})`);
  return raw as Device;
}

/**
 * sha256 of a device file with line endings normalized to LF, so that a CRLF checkout on Windows
 * (git `autocrlf`) does not break the integrity check. Device files are written with LF.
 */
export const deviceSha256 = (deviceText: string) => sha256Hex(deviceText.replace(/\r\n/g, '\n'));
export const integrityOf = (deviceText: string) => `sha256:${deviceSha256(deviceText)}`;

/** Lookup tables over a device. */
export class DeviceIndex {
  readonly pins = new Map<string, DevicePin>();
  /** Signal name → pins offering it (device order). */
  readonly signalPins = new Map<string, DevicePin[]>();

  constructor(readonly device: Device) {
    for (const pin of device.pins) {
      if (!this.pins.has(pin.name)) this.pins.set(pin.name, pin);
      for (const s of pin.signals) {
        if (s.kind === 'gpio') continue;
        const list = this.signalPins.get(s.name) ?? [];
        list.push(pin);
        this.signalPins.set(s.name, list);
      }
    }
  }

  pin(name: string): DevicePin | undefined {
    return this.pins.get(name);
  }

  signal(pin: DevicePin, name: string): DeviceSignal | undefined {
    return pin.signals.find((s) => s.name === name);
  }

  gpio(pin: DevicePin): DeviceSignal | undefined {
    return pin.signals.find((s) => s.kind === 'gpio');
  }

  /** All GPIO pin names (for completion and schemas). */
  gpioPins(): string[] {
    return this.device.pins.filter((p) => p.type === 'io' && this.gpio(p)).map((p) => p.name);
  }

  /** Every function name a board may use on `pin`. */
  functionsOf(pin: DevicePin): string[] {
    const out: string[] = [];
    const gpio = this.gpio(pin);
    if (gpio) {
      const modes = gpio.modes ?? [];
      if (modes.includes('input')) out.push('GPIO_Input');
      if (modes.includes('output')) out.push('GPIO_Output');
      if (modes.includes('analog')) out.push('GPIO_Analog');
      if (modes.includes('exti')) out.push('GPIO_EXTI');
    }
    for (const s of pin.signals) if (s.kind !== 'gpio') out.push(s.name);
    return out;
  }

  /** Every function name of the device. */
  allFunctions(): string[] {
    return ['GPIO_Input', 'GPIO_Output', 'GPIO_Analog', 'GPIO_EXTI', ...[...this.signalPins.keys()].sort()];
  }
}
