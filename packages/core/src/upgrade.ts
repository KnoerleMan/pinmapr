import type { Device } from '@pinmapr/model';
import type { Diagnostic } from './diagnostics';
import { integrityOf, parseDevice } from './device';
import { editBoard } from './edit';
import { validateBoard } from './validate';

/** Compare pack versions `YYYY.MM.N` (also works for other dot-separated numbers). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export interface PinChange {
  pin: string;
  added: string[];
  removed: string[];
  /** Signals whose AF number changed. */
  af: { signal: string; from: number | null; to: number | null }[];
  traits: boolean;
}

/** Per-pin differences between two versions of a device file. */
export function deviceDiff(before: Device, after: Device): PinChange[] {
  const out: PinChange[] = [];
  const pins = new Map(after.pins.map((p) => [p.name, p]));
  const names = [...new Set([...before.pins.map((p) => p.name), ...after.pins.map((p) => p.name)])];
  for (const name of names) {
    const a = before.pins.find((p) => p.name === name);
    const b = pins.get(name);
    const sa = new Map((a?.signals ?? []).map((s) => [s.name, s]));
    const sb = new Map((b?.signals ?? []).map((s) => [s.name, s]));
    const change: PinChange = {
      pin: name,
      added: [...sb.keys()].filter((s) => !sa.has(s)),
      removed: [...sa.keys()].filter((s) => !sb.has(s)),
      af: [...sa.keys()]
        .filter((s) => sb.has(s) && (sa.get(s)!.af ?? null) !== (sb.get(s)!.af ?? null))
        .map((s) => ({ signal: s, from: sa.get(s)!.af ?? null, to: sb.get(s)!.af ?? null })),
      traits: JSON.stringify(a?.traits ?? null) !== JSON.stringify(b?.traits ?? null),
    };
    if (change.added.length || change.removed.length || change.af.length || change.traits) out.push(change);
  }
  return out;
}

export interface UpgradeImpact {
  boardFile: string;
  part: string;
  from: string;
  to: string;
  /** Changed pins that the board uses (by signal or reservation). */
  usedPinChanges: PinChange[];
  /** Number of changed pins in the device file overall. */
  changedPins: number;
  /** Diagnostics after the upgrade that did not exist before. */
  newDiagnostics: Diagnostic[];
  /** Diagnostics before the upgrade that are gone afterwards. */
  resolvedDiagnostics: Diagnostic[];
  /** Board text after updating `device.pack` and `device.integrity`. */
  updatedText: string;
}

const key = (d: Diagnostic) => `${d.rule}|${d.signal ?? ''}|${d.message}`;

export interface UpgradeInput {
  boardText: string;
  boardFile: string;
  configText?: string | undefined;
  oldDeviceText: string | undefined;
  newDeviceText: string;
  newPack: string;
}

/** What upgrading a board to another device file version would change. Nothing is written. */
export function upgradeImpact(input: UpgradeInput): UpgradeImpact {
  const before = validateBoard({
    boardText: input.boardText,
    boardFile: input.boardFile,
    deviceText: input.oldDeviceText,
    configText: input.configText,
  });
  let updatedText = editBoard(input.boardText, { op: 'setDevice', field: 'pack', value: input.newPack }).text;
  updatedText = editBoard(updatedText, {
    op: 'setDevice',
    field: 'integrity',
    value: integrityOf(input.newDeviceText),
  }).text;
  const after = validateBoard({
    boardText: updatedText,
    boardFile: input.boardFile,
    deviceText: input.newDeviceText,
    configText: input.configText,
  });
  const newDevice = parseDevice(input.newDeviceText);
  const changes = before.device ? deviceDiff(before.device, newDevice) : [];
  const used = new Set([
    ...after.signals.map((s) => s.pinName),
    ...Object.keys(after.loaded.board?.reserved ?? {}),
  ]);
  const beforeKeys = new Set(before.diagnostics.filter((d) => d.rule !== 'pack-integrity').map(key));
  const afterKeys = new Set(after.diagnostics.map(key));
  return {
    boardFile: input.boardFile,
    part: newDevice.part,
    from: before.loaded.board?.device?.pack ?? '?',
    to: input.newPack,
    usedPinChanges: changes.filter((c) => used.has(c.pin)),
    changedPins: changes.length,
    newDiagnostics: after.diagnostics.filter((d) => !beforeKeys.has(key(d))),
    resolvedDiagnostics: before.diagnostics.filter(
      (d) => d.rule !== 'pack-integrity' && !afterKeys.has(key(d)),
    ),
    updatedText,
  };
}

/** Markdown report of upgrade impacts, one section per board. */
export function formatImpacts(impacts: readonly UpgradeImpact[]): string {
  const lines: string[] = ['# Data pack upgrade', ''];
  if (!impacts.length) lines.push('No board needs an upgrade.', '');
  for (const i of impacts) {
    lines.push(
      `## ${i.boardFile}`,
      '',
      `${i.part}: ${i.from} → ${i.to}. ${i.changedPins} pin(s) changed in the device file.`,
      '',
    );
    if (!i.newDiagnostics.length && !i.usedPinChanges.length) lines.push('No effect on this board.', '');
    if (i.newDiagnostics.length) {
      lines.push('**New findings after the upgrade:**', '');
      for (const d of i.newDiagnostics)
        lines.push(`- ${d.severity} \`${d.rule}\`${d.signal ? ` ${d.signal}` : ''}: ${d.message}`);
      lines.push('');
    }
    if (i.resolvedDiagnostics.length) {
      lines.push('**Resolved by the upgrade:**', '');
      for (const d of i.resolvedDiagnostics)
        lines.push(`- \`${d.rule}\`${d.signal ? ` ${d.signal}` : ''}: ${d.message}`);
      lines.push('');
    }
    if (i.usedPinChanges.length) {
      lines.push(
        '**Changed pins used by this board:**',
        '',
        '| Pin | Added | Removed | AF changes | Traits |',
        '| --- | --- | --- | --- | --- |',
      );
      for (const c of i.usedPinChanges) {
        lines.push(
          `| ${c.pin} | ${c.added.join(', ')} | ${c.removed.join(', ')} | ${c.af.map((a) => `${a.signal} ${a.from}→${a.to}`).join(', ')} | ${c.traits ? 'changed' : ''} |`,
        );
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}
