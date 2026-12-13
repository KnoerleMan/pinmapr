import type { Board, Device } from '@pinmapr/model';
import { TODO } from '@pinmapr/model';
import type { Diagnostic, DiagnosticSeverity } from './diagnostics';
import { devicePath, integrityOf, type DeviceIndex } from './device';
import type { ResolvedSignal } from './resolve';
import { isGpioFunction } from './resolve';
import type { SourceDoc } from './yaml-doc';

export interface RuleInfo {
  id: string;
  severity: DiagnosticSeverity;
  description: string;
  /** The severity cannot be changed in `pinmapr.config.yaml` (per-signal `ignore` still works). */
  fixed?: boolean;
}

export const RULES: RuleInfo[] = [
  { id: 'yaml-syntax', severity: 'error', fixed: true, description: 'The file is not valid YAML.' },
  {
    id: 'schema',
    severity: 'error',
    fixed: true,
    description: 'The file does not match the board-1 schema.',
  },
  {
    id: 'device-missing',
    severity: 'error',
    fixed: true,
    description: 'The vendored device file is missing or invalid.',
  },
  {
    id: 'pack-integrity',
    severity: 'error',
    description: 'The vendored device file does not match `device.integrity` or the board.',
  },
  { id: 'pin-unknown', severity: 'error', description: 'The pin does not exist on the device.' },
  { id: 'pin-conflict', severity: 'error', description: 'Several signals use the same pin.' },
  { id: 'signal-unavailable', severity: 'error', description: 'The function is not available on the pin.' },
  {
    id: 'peripheral-unknown',
    severity: 'error',
    description: 'The declared peripheral does not exist on the device.',
  },
  {
    id: 'peripheral-split',
    severity: 'error',
    description: 'A signal belongs to another peripheral than its group declares.',
  },
  {
    id: 'peripheral-incomplete',
    severity: 'warning',
    description: 'A declared peripheral lacks signals its routing rules require.',
  },
  { id: 'reserved-used', severity: 'error', description: 'A signal uses a reserved pin.' },
  {
    id: 'system-pin',
    severity: 'warning',
    description:
      'The pin has a system function after reset (debug, oscillator) that the assignment disables.',
  },
  {
    id: 'not-5v-tolerant',
    severity: 'error',
    description: 'A 5 V signal (`fiveVolt: true`) is on a pin that is not 5 V tolerant.',
  },
  {
    id: 'output-init-missing',
    severity: 'error',
    fixed: true,
    description: 'A GPIO output does not declare `init: low` or `init: high`.',
  },
  {
    id: 'i2c-push-pull',
    severity: 'warning',
    description: 'An I2C line (SCL, SDA, SMBA) is push-pull; the bus needs open-drain outputs.',
  },
  {
    id: 'naming',
    severity: 'warning',
    description: 'Group or signal names violate the naming convention or collide in generated code.',
  },
  { id: 'todo', severity: 'warning', description: 'A value is still `TODO`.' },
  { id: 'ignore-invalid', severity: 'warning', description: 'An `ignore` entry names an unknown rule.' },
];

export const RULE_IDS = new Set(RULES.map((r) => r.id));

export interface RuleContext {
  file: string;
  source: SourceDoc;
  board: Board;
  device: Device | undefined;
  deviceText: string | undefined;
  index: DeviceIndex | undefined;
  signals: ResolvedSignal[];
  naming: { group: RegExp; signal: RegExp };
}

type Emit = (d: Omit<Diagnostic, 'severity' | 'file'>) => void;

const usable = (s: ResolvedSignal) => s.pinName !== TODO;

/** I2C bus lines of any I2C instance (`I2C1_SCL`, `FMPI2C1_SDA`, `I2C4_SMBA`). */
export const isI2cLine = (fn: string) => /^(FMP)?I2C\d*_(SCL|SDA|SMBA)$/.test(fn);

export function runRules(ctx: RuleContext, emit: Emit): void {
  const { source, board, device, index, signals } = ctx;
  const part = board.device.part;

  // --- device / pack ------------------------------------------------------------------------
  if (ctx.deviceText !== undefined && device) {
    if (device.part !== part) {
      emit({
        rule: 'pack-integrity',
        message: `The vendored device file is for ${device.part}, not ${part}.`,
        range: source.valueRange(['device', 'part']),
      });
    }
    const actual = integrityOf(ctx.deviceText);
    const expected = board.device.integrity;
    if (!expected) {
      emit({
        rule: 'pack-integrity',
        message: `No device.integrity; expected ${actual} (run \`pinmapr pack add ${part}\`).`,
        range: source.keyRange(['device']),
        data: { integrity: actual },
      });
    } else if (expected !== actual) {
      emit({
        rule: 'pack-integrity',
        message: `${devicePath(part)} does not match device.integrity (actual ${actual}). The file was changed or a different pack version was vendored.`,
        range: source.valueRange(['device', 'integrity']),
        data: { integrity: actual },
      });
    }
  }

  // --- per signal ---------------------------------------------------------------------------
  const usedPins = new Map<string, ResolvedSignal[]>();
  for (const s of signals) {
    if (!usable(s) || !s.pin) continue;
    usedPins.set(s.pinName, [...(usedPins.get(s.pinName) ?? []), s]);
  }

  for (const s of signals) {
    const pinPath = [...s.path, 'pin'];
    const fnPath = [...s.path, 'function'];
    if (s.pinName === TODO)
      emit({
        rule: 'todo',
        message: `${s.id}: pin is TODO.`,
        range: source.valueRange(pinPath),
        signal: s.id,
      });
    if (s.function === TODO)
      emit({
        rule: 'todo',
        message: `${s.id}: function is TODO.`,
        range: source.valueRange(fnPath),
        signal: s.id,
      });

    for (const ruleId of Object.keys(s.raw.ignore ?? {})) {
      if (!RULE_IDS.has(ruleId)) {
        emit({
          rule: 'ignore-invalid',
          message: `Unknown rule '${ruleId}' in ignore.`,
          range: source.keyRange([...s.path, 'ignore', ruleId]),
          signal: s.id,
        });
      }
    }

    if (s.function === 'GPIO_Output' && s.init === null) {
      emit({
        rule: 'output-init-missing',
        message: `${s.id} is an output and must declare init: low or init: high.`,
        range: source.keyRange(s.path),
        signal: s.id,
      });
    }

    if (isI2cLine(s.function) && s.output === 'push-pull') {
      const explicit = s.raw.output !== undefined;
      emit({
        rule: 'i2c-push-pull',
        message: `${s.id} is an I2C line but ${explicit ? 'set to' : 'defaults to'} push-pull; use output: open-drain.`,
        range: explicit ? source.valueRange([...s.path, 'output']) : source.keyRange(s.path),
        signal: s.id,
      });
    }

    if (!index || !device) continue;
    if (usable(s) && !s.pin) {
      emit({
        rule: 'pin-unknown',
        message: `Pin ${s.pinName} does not exist on ${device.part} (${device.package}).`,
        range: source.valueRange(pinPath),
        signal: s.id,
        data: { pin: s.pinName },
      });
      continue;
    }
    if (!s.pin || s.function === TODO) continue;

    if (!s.signal) {
      const offering = isGpioFunction(s.function)
        ? index.gpioPins().map((p) => index.pin(p)!)
        : (index.signalPins.get(s.function) ?? []);
      let message: string;
      let suggestions: string[] = [];
      if (s.pin.type !== 'io') {
        message = `${s.pinName} is a ${s.pin.type} pin and cannot be used for ${s.function}.`;
      } else if (offering.length === 0) {
        message = `${s.function} does not exist on ${device.part}.`;
      } else {
        const free = offering
          .filter((p) => !usedPins.has(p.name) && !board.reserved?.[p.name])
          .map((p) => p.name);
        const used = offering.map((p) => p.name).filter((p) => !free.includes(p));
        suggestions = [...free, ...used];
        const shown = isGpioFunction(s.function)
          ? ''
          : ` Available on: ${suggestions.join(', ')}${free.length ? ` (free: ${free.join(', ')})` : ' (none free)'}.`;
        message = `${s.function} is not available on ${s.pinName}.${shown}`;
      }
      emit({
        rule: 'signal-unavailable',
        message,
        range: source.valueRange(fnPath),
        signal: s.id,
        data: { pin: s.pinName, function: s.function, suggestions },
      });
    }

    const reason = board.reserved?.[s.pinName];
    if (reason !== undefined) {
      emit({
        rule: 'reserved-used',
        message: `${s.pinName} is reserved: ${reason}.`,
        range: source.valueRange(pinPath),
        signal: s.id,
        data: { pin: s.pinName },
      });
    }

    const conflicts = usedPins.get(s.pinName) ?? [];
    if (conflicts.length > 1) {
      emit({
        rule: 'pin-conflict',
        message: `${s.pinName} is also used by ${conflicts
          .filter((o) => o !== s)
          .map((o) => o.id)
          .join(', ')}.`,
        range: source.valueRange(pinPath),
        signal: s.id,
        data: { pin: s.pinName },
      });
    }
    // Pads that share a port bit (PC2 / PC2_C): only analog use of both is fine.
    if (s.pin.port !== undefined && s.mode !== 'analog') {
      for (const [other, users] of usedPins) {
        if (other === s.pinName) continue;
        const op = index.pin(other);
        if (op?.port === s.pin.port && op.index === s.pin.index) {
          emit({
            rule: 'pin-conflict',
            message: `${s.pinName} and ${other} share port bit P${s.pin.port}${s.pin.index} (used by ${users.map((u) => u.id).join(', ')}).`,
            range: source.valueRange(pinPath),
            signal: s.id,
            data: { pin: s.pinName },
          });
        }
      }
    }

    const resetFn = /\(([^)]+)\)\s*$/.exec(s.pin.label ?? '')?.[1];
    if (resetFn && resetFn !== s.pinName && s.signal?.kind !== 'system') {
      emit({
        rule: 'system-pin',
        message: `${s.pinName} is ${resetFn} after reset; using it for ${s.function} disables that function.`,
        range: source.valueRange(pinPath),
        signal: s.id,
        data: { pin: s.pinName },
      });
    }

    if (s.raw.fiveVolt) {
      const traits = s.pin.traits;
      if (traits?.fiveVoltTolerant === false) {
        emit({
          rule: 'not-5v-tolerant',
          message: `${s.pinName} (${traits.ioStructure ?? 'TT'}) is not 5 V tolerant.`,
          range: source.valueRange(pinPath),
          signal: s.id,
          data: { pin: s.pinName },
        });
      } else if (
        traits?.ioStructure?.startsWith('FT') &&
        traits.ioStructure.includes('a') &&
        s.mode === 'analog'
      ) {
        emit({
          rule: 'not-5v-tolerant',
          message: `${s.pinName} (${traits.ioStructure}) is not 5 V tolerant in analog mode.`,
          range: source.valueRange(pinPath),
          signal: s.id,
          data: { pin: s.pinName },
        });
      } else if (traits?.fiveVoltTolerant === undefined) {
        emit({
          rule: 'not-5v-tolerant',
          message: `${s.pinName} has no curated 5 V tolerance data; check the datasheet.`,
          range: source.valueRange(pinPath),
          signal: s.id,
          data: { pin: s.pinName },
        });
      }
    }
  }

  // --- reserved pins --------------------------------------------------------------------------
  if (index && device) {
    for (const pin of Object.keys(board.reserved ?? {})) {
      if (!index.pin(pin)) {
        emit({
          rule: 'pin-unknown',
          message: `Reserved pin ${pin} does not exist on ${device.part} (${device.package}).`,
          range: source.keyRange(['reserved', pin]),
          data: { pin },
        });
      }
    }
  }

  // --- groups / peripherals -------------------------------------------------------------------
  if (index && device) {
    for (const [group, g] of Object.entries(board.groups)) {
      const p = g.peripheral;
      if (!p) continue;
      const rules = device.peripherals[p];
      if (!rules) {
        emit({
          rule: 'peripheral-unknown',
          message: `Peripheral ${p} does not exist on ${device.part}.`,
          range: source.valueRange(['groups', group, 'peripheral']),
        });
        continue;
      }
      const members = signals.filter(
        (s) => s.group === group && s.function !== TODO && !isGpioFunction(s.function),
      );
      const suffixes = new Set<string>();
      for (const s of members) {
        const owner =
          s.signal?.peripheral ??
          index.signalPins.get(s.function)?.[0]?.signals.find((x) => x.name === s.function)?.peripheral;
        if (owner && owner !== p) {
          emit({
            rule: 'peripheral-split',
            message: `${s.id} uses ${owner}, but group ${group} declares ${p}.`,
            range: source.valueRange([...s.path, 'function']),
            signal: s.id,
          });
        } else if (s.function.startsWith(`${p}_`)) {
          suffixes.add(s.function.slice(p.length + 1));
        }
      }
      const missing = (rules.requires ?? []).filter((alts) => !alts.some((a) => suffixes.has(a)));
      if (missing.length) {
        emit({
          rule: 'peripheral-incomplete',
          message: `${p} needs ${missing.map((alts) => alts.join(' or ')).join(', ')} (group ${group}).`,
          range: source.keyRange(['groups', group]),
          data: { missing },
        });
      }
    }
  }

  // --- naming -------------------------------------------------------------------------------
  const flat = new Map<string, string>();
  for (const [group, g] of Object.entries(board.groups)) {
    if (!ctx.naming.group.test(group)) {
      emit({
        rule: 'naming',
        message: `Group name '${group}' does not match ${ctx.naming.group.source}.`,
        range: source.keyRange(['groups', group]),
      });
    }
    for (const name of Object.keys(g.signals)) {
      const id = `${group}.${name}`;
      if (!ctx.naming.signal.test(name)) {
        emit({
          rule: 'naming',
          message: `Signal name '${name}' does not match ${ctx.naming.signal.source}.`,
          range: source.keyRange(['groups', group, 'signals', name]),
          signal: id,
        });
      }
      const key = `${group}_${name}`.toLowerCase();
      const other = flat.get(key);
      if (other) {
        emit({
          rule: 'naming',
          message: `${id} and ${other} produce the same identifier in generated code.`,
          range: source.keyRange(['groups', group, 'signals', name]),
          signal: id,
        });
      } else flat.set(key, id);
    }
  }
}
