import type { DeviceIndex, ValidationResult } from '@pinmapr/core';
import type { BoardState, DeviceView, DiagnosticView, GroupView, SignalView } from '@pinmapr/model';

const PROPERTIES = ['pull', 'speed', 'output', 'init', 'note', 'fiveVolt'] as const;

/** Device data for the webview. */
export function deviceView(index: DeviceIndex): DeviceView {
  const { device } = index;
  return {
    part: device.part,
    package: device.package,
    pins: device.pins.map((pin) => ({
      name: pin.name,
      position: pin.position,
      type: pin.type,
      functions: index.functionsOf(pin),
      signals: pin.signals
        .filter((s) => s.kind !== 'gpio')
        .map((s) => ({ name: s.name, kind: s.kind, af: s.af ?? null, peripheral: s.peripheral ?? null })),
      ioStructure: pin.traits?.ioStructure ?? null,
      fiveVoltTolerant: pin.traits?.fiveVoltTolerant ?? null,
    })),
    peripherals: Object.fromEntries(Object.entries(device.peripherals).map(([name, p]) => [name, p.type])),
  };
}

/** What the webview renders for a board, computed from one validation result. */
export function boardState(result: ValidationResult, file: string, version: number): BoardState {
  const { board, source } = result.loaded;
  const syntax = result.diagnostics.find((d) => d.rule === 'yaml-syntax');
  const groupRanges: { name: string; start: number; end: number }[] = [];
  const groups: GroupView[] = [];
  for (const [name, group] of Object.entries(board?.groups ?? {})) {
    // From the group's key to the end of its value: group diagnostics point at the key.
    const pair = source.pair(['groups', name]);
    const start = (pair?.key as { range?: number[] } | undefined)?.range?.[0];
    const end = (pair?.value as { range?: number[] } | null | undefined)?.range?.[1];
    if (start !== undefined && end !== undefined) groupRanges.push({ name, start, end });
    const signals: SignalView[] = [];
    for (const [signalName, raw] of Object.entries(group.signals ?? {})) {
      const resolved = result.signals.find((s) => s.group === name && s.name === signalName);
      const key = source.pair(['groups', name, 'signals', signalName])?.key as
        { range?: number[] } | undefined;
      signals.push({
        id: `${name}.${signalName}`,
        group: name,
        name: signalName,
        pin: raw.pin,
        function: raw.function,
        af: resolved?.af ?? null,
        mode: resolved?.mode ?? 'unresolved',
        pull: resolved?.pull ?? raw.pull ?? 'none',
        speed: resolved?.speed ?? raw.speed ?? 'low',
        output: resolved?.output ?? raw.output ?? 'push-pull',
        init: resolved?.init ?? raw.init ?? null,
        note: raw.note ?? null,
        explicit: PROPERTIES.filter((p) => raw[p] !== undefined),
        ignore: { ...(raw.ignore ?? {}) },
        offset: key?.range?.[0] ?? 0,
      });
    }
    groups.push({ name, peripheral: group.peripheral ?? null, note: group.note ?? null, signals });
  }

  const diagnostics: DiagnosticView[] = result.diagnostics.map((d) => {
    const group =
      d.signal?.split('.')[0] ??
      groupRanges.find((g) => d.range.start.offset >= g.start && d.range.start.offset < g.end)?.name ??
      null;
    return {
      rule: d.rule,
      severity: d.severity,
      message: d.message,
      signal: d.signal ?? null,
      group,
      line: d.range.start.line,
    };
  });

  return {
    file,
    version,
    name: board?.board?.name ?? null,
    part: board?.device?.part ?? null,
    groups,
    reserved: Object.entries(board?.reserved ?? {}).map(([pin, reason]) => ({ pin, reason })),
    defaults: {
      pull: board?.defaults?.pull ?? null,
      speed: board?.defaults?.speed ?? null,
      output: board?.defaults?.output ?? null,
    },
    diagnostics,
    problem: syntax
      ? `The file has YAML syntax errors (line ${syntax.range.start.line}): ${syntax.message} Fix them in the text editor.`
      : board === undefined
        ? 'The file is not a pinmapr board file.'
        : null,
  };
}
