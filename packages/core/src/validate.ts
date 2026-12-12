import { Value } from '@sinclair/typebox/value';
import { Config, type Device, type Severity } from '@pinmapr/model';
import { loadBoard, type LoadedBoard } from './board';
import { compareDiagnostics, type Diagnostic } from './diagnostics';
import { DeviceError, DeviceIndex, devicePath, parseDevice } from './device';
import { resolveBoard, type ResolvedSignal } from './resolve';
import { RULES, runRules } from './rules';
import { SourceDoc } from './yaml-doc';

export interface ValidateInput {
  boardText: string;
  boardFile: string;
  /** Content of `.pinmapr/devices/<part>.json`; undefined if the file does not exist. */
  deviceText?: string | undefined;
  /** Content of `pinmapr.config.yaml`, if any. */
  configText?: string | undefined;
  configFile?: string | undefined;
}

export interface ValidationResult {
  loaded: LoadedBoard;
  device: Device | undefined;
  index: DeviceIndex | undefined;
  signals: ResolvedSignal[];
  /** Effective diagnostics, sorted by position. */
  diagnostics: Diagnostic[];
  /** Diagnostics suppressed by a per-signal `ignore`. */
  suppressed: Diagnostic[];
}

export const DEFAULT_NAMING = { group: '^[a-z][a-z0-9_]*$', signal: '^[a-z][a-z0-9_]*$' };

export interface LoadedConfig {
  config: Config;
  diagnostics: Diagnostic[];
}

export function loadConfig(text: string | undefined, file = 'pinmapr.config.yaml'): LoadedConfig {
  if (text === undefined) return { config: {}, diagnostics: [] };
  const source = new SourceDoc(text);
  const diagnostics: Diagnostic[] = source.doc.errors.map((e) => ({
    rule: 'yaml-syntax',
    severity: 'error',
    message: e.message.split('\n')[0]!,
    file,
    range: source.range(e.pos[0], e.pos[1]),
  }));
  if (diagnostics.length) return { config: {}, diagnostics };
  const raw: unknown = source.doc.toJS() ?? {};
  for (const e of Value.Errors(Config, raw)) {
    const path = e.path.split('/').slice(1);
    diagnostics.push({
      rule: 'schema',
      severity: 'error',
      message: `${e.path || '/'}: ${e.message}`,
      file,
      range: source.valueRange(path),
    });
  }
  if (diagnostics.length) return { config: {}, diagnostics };
  const config = raw as Config;
  for (const [rule] of Object.entries(config.rules ?? {})) {
    const info = RULES.find((r) => r.id === rule);
    if (!info || info.fixed) {
      diagnostics.push({
        rule: 'schema',
        severity: 'warning',
        message: info ? `The severity of '${rule}' cannot be changed.` : `Unknown rule '${rule}'.`,
        file,
        range: source.keyRange(['rules', rule]),
      });
    }
  }
  for (const key of ['group', 'signal'] as const) {
    const pattern = config.naming?.[key];
    if (pattern === undefined) continue;
    try {
      new RegExp(pattern);
    } catch {
      diagnostics.push({
        rule: 'schema',
        severity: 'error',
        message: `naming.${key} is not a valid regular expression.`,
        file,
        range: source.valueRange(['naming', key]),
      });
      delete config.naming![key];
    }
  }
  return { config, diagnostics };
}

/** Load, resolve and validate a board. Pure: all file contents are passed in. */
export function validateBoard(input: ValidateInput): ValidationResult {
  const loaded = loadBoard(input.boardText, input.boardFile);
  const { config, diagnostics: configDiagnostics } = loadConfig(input.configText, input.configFile);
  const diagnostics: Diagnostic[] = [...loaded.diagnostics, ...configDiagnostics];
  const suppressed: Diagnostic[] = [];
  const board = loaded.board;
  if (!board) return { loaded, device: undefined, index: undefined, signals: [], diagnostics, suppressed };

  let device: Device | undefined;
  if (input.deviceText === undefined) {
    diagnostics.push({
      rule: 'device-missing',
      severity: 'error',
      message: `Device file ${devicePath(board.device.part)} not found. Run \`pinmapr pack add ${board.device.part}\`.`,
      file: input.boardFile,
      range: loaded.source.valueRange(['device', 'part']),
    });
  } else {
    try {
      device = parseDevice(input.deviceText, devicePath(board.device.part));
    } catch (e) {
      if (!(e instanceof DeviceError)) throw e;
      diagnostics.push({
        rule: 'device-missing',
        severity: 'error',
        message: e.message,
        file: input.boardFile,
        range: loaded.source.valueRange(['device', 'part']),
      });
    }
  }
  const index = device ? new DeviceIndex(device) : undefined;
  const signals = resolveBoard(board, index);

  const severities = new Map<string, Severity>(RULES.map((r) => [r.id, r.severity]));
  for (const [rule, sev] of Object.entries(config.rules ?? {})) {
    if (!RULES.find((r) => r.id === rule)?.fixed) severities.set(rule, sev);
  }
  const ignores = new Map(signals.map((s) => [s.id, s.raw.ignore ?? {}]));
  const naming = {
    group: new RegExp(config.naming?.group ?? DEFAULT_NAMING.group),
    signal: new RegExp(config.naming?.signal ?? DEFAULT_NAMING.signal),
  };

  runRules(
    {
      file: input.boardFile,
      source: loaded.source,
      board,
      device,
      deviceText: input.deviceText,
      index,
      signals,
      naming,
    },
    (d) => {
      const severity = severities.get(d.rule) ?? 'error';
      if (severity === 'off') return;
      const diag: Diagnostic = { ...d, severity, file: input.boardFile };
      if (d.signal && ignores.get(d.signal)?.[d.rule] !== undefined) suppressed.push(diag);
      else diagnostics.push(diag);
    },
  );
  diagnostics.sort(compareDiagnostics);
  return { loaded, device, index, signals, diagnostics, suppressed };
}
