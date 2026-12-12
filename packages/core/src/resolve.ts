import type {
  Board,
  BoardSignal,
  DevicePin,
  DeviceSignal,
  Level,
  OutputType,
  Pull,
  SignalMode,
  Speed,
} from '@pinmapr/model';
import type { DeviceIndex } from './device';

export interface ResolvedSignal {
  /** `<group>.<name>` */
  id: string;
  group: string;
  name: string;
  /** Path of the signal in the board file. */
  path: string[];
  raw: BoardSignal;
  pinName: string;
  function: string;
  /** Undefined if the pin does not exist in the device. */
  pin: DevicePin | undefined;
  /** Device signal used (for GPIO functions: the `GPIO` entry). Undefined if not available on the pin. */
  signal: DeviceSignal | undefined;
  mode: SignalMode;
  af: number | null;
  peripheral: string | null;
  pull: Pull;
  speed: Speed;
  output: OutputType;
  init: Level | null;
}

const GPIO_MODES: Record<string, { mode: SignalMode; required: string }> = {
  GPIO_Input: { mode: 'input', required: 'input' },
  GPIO_Output: { mode: 'output', required: 'output' },
  GPIO_Analog: { mode: 'analog', required: 'analog' },
  GPIO_EXTI: { mode: 'exti', required: 'exti' },
};

export const isGpioFunction = (fn: string) => fn in GPIO_MODES;

/** Resolve every signal of the board against the device. Pure; tolerant of missing data. */
export function resolveBoard(board: Board, index: DeviceIndex | undefined): ResolvedSignal[] {
  const out: ResolvedSignal[] = [];
  const d = board.defaults ?? {};
  for (const [group, g] of Object.entries(board.groups)) {
    for (const [name, raw] of Object.entries(g.signals)) {
      const pin = index?.pin(raw.pin);
      let signal: DeviceSignal | undefined;
      let mode: SignalMode = 'unresolved';
      const gpio = GPIO_MODES[raw.function];
      if (pin && index) {
        if (gpio) {
          const s = index.gpio(pin);
          if (s && (s.modes ?? []).includes(gpio.required as never)) {
            signal = s;
            mode = gpio.mode;
          }
        } else {
          signal = index.signal(pin, raw.function);
          if (signal)
            mode = signal.kind === 'af' ? 'alternate' : signal.kind === 'analog' ? 'analog' : 'system';
        }
      }
      out.push({
        id: `${group}.${name}`,
        group,
        name,
        path: ['groups', group, 'signals', name],
        raw,
        pinName: raw.pin,
        function: raw.function,
        pin,
        signal,
        mode,
        af: mode === 'alternate' ? (signal?.af ?? null) : null,
        peripheral: gpio ? null : (signal?.peripheral ?? null),
        pull: raw.pull ?? d.pull ?? 'none',
        speed: raw.speed ?? d.speed ?? 'low',
        output: raw.output ?? d.output ?? 'push-pull',
        init: raw.init ?? null,
      });
    }
  }
  return out;
}
