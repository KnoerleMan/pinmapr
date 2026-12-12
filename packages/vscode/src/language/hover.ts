import { isGpioFunction, type ValidationResult } from '@pinmapr/core';
import type { DevicePin } from '@pinmapr/model';
import { BoardInfo, functionDetail, TODO } from './board-info';
import { locate } from './locate';

export interface HoverInfo {
  markdown: string;
  start: number;
  end: number;
}

const md = (s: string) => s.replace(/([\\`*_{}[\]<>|])/g, '\\$1');

export function pinMarkdown(pin: DevicePin, info: BoardInfo, part: string, pkg: string): string {
  const lines = [
    `**${pin.name}**${pin.label && pin.label !== pin.name ? ` (${md(pin.label)})` : ''} · ${pkg} position ${pin.position} · ${pin.type}`,
  ];
  const traits = pin.traits;
  const facts: string[] = [];
  if (traits?.ioStructure) facts.push(`I/O structure ${traits.ioStructure}`);
  if (traits?.fiveVoltTolerant !== undefined)
    facts.push(traits.fiveVoltTolerant ? '5 V tolerant' : 'not 5 V tolerant');
  if (facts.length) lines.push('', facts.join(' · '));
  for (const n of traits?.notes ?? []) lines.push('', `_${md(n)}_`);
  lines.push('', `Status: ${md(info.status(pin.name))}`);
  const signals = pin.signals.filter((s) => s.kind !== 'gpio');
  if (signals.length) {
    lines.push('', '| Signal | Mux |', '| --- | --- |');
    for (const s of signals) lines.push(`| ${md(s.name)} | ${s.kind === 'af' ? `AF${s.af}` : s.kind} |`);
  }
  lines.push('', `_${md(part)}_`);
  return lines.join('\n');
}

export function hover(text: string, offset: number, result: ValidationResult): HoverInfo | undefined {
  const at = locate(text, offset);
  const index = result.index;
  if (!at || !index || !at.value || at.value === TODO) return undefined;
  const info = new BoardInfo(result);
  const range = { start: at.start, end: at.end };
  const { part, package: pkg } = index.device;

  if (at.kind === 'pin' || at.kind === 'reserved') {
    const pin = index.pin(at.value);
    if (!pin) return { markdown: `\`${md(at.value)}\` does not exist on ${md(part)}.`, ...range };
    return { markdown: pinMarkdown(pin, info, part, pkg), ...range };
  }
  if (at.kind === 'function') {
    const current = info.signal(at.group, at.name);
    const where = info.pinsFor(at.value, current);
    const lines: string[] = [`**${md(at.value)}**`];
    if (current?.pin && info.offers(current.pin, at.value)) {
      const s = current.pin.signals.find((x) => x.name === at.value);
      lines.push(
        '',
        `On ${current.pin.name}: ${functionDetail(current.pin, at.value)}${s?.peripheral ? ` · peripheral ${s.peripheral}` : ''}`,
      );
    }
    if (!isGpioFunction(at.value)) {
      if (where.free.length + where.used.length === 0) lines.push('', `Not available on ${md(part)}.`);
      else {
        const others = where.free.filter((p) => p !== current?.pinName);
        lines.push('', `${current?.pin ? 'Other free pins' : 'Free pins'}: ${others.join(', ') || 'none'}`);
        if (where.used.length)
          lines.push(
            '',
            `Used pins: ${where.used.map((p) => `${p} (${md(info.status(p, current))})`).join(', ')}`,
          );
      }
    }
    return { markdown: lines.join('\n'), ...range };
  }
  if (at.kind === 'peripheral') {
    const p = index.device.peripherals?.[at.value];
    if (!p) return { markdown: `\`${md(at.value)}\` is not a peripheral of ${md(part)}.`, ...range };
    const lines = [`**${md(at.value)}** · ${md(p.type)}`];
    if (p.requires?.length) {
      lines.push('', `Requires: ${p.requires.map((alts) => alts.map(md).join(' or ')).join(', ')}`);
    }
    return { markdown: lines.join('\n'), ...range };
  }
  return undefined;
}
