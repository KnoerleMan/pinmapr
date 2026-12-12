import type { ValidationResult } from '@pinmapr/core';
import { OutputType, Pull, Speed, Level } from '@pinmapr/model';
import { BoardInfo, functionDetail, TODO } from './board-info';
import { locate } from './locate';

export interface CompletionEntry {
  label: string;
  detail?: string;
  documentation?: string;
  /** Sort key; the editor shows entries in this order. */
  sortText: string;
  kind: 'pin' | 'function' | 'value' | 'peripheral';
  /** Range replaced by the entry. */
  start: number;
  end: number;
}

const literals = (schema: { anyOf: { const: string }[] }) => schema.anyOf.map((s) => s.const);

const VALUES: Record<string, string[]> = {
  pull: literals(Pull as never),
  speed: literals(Speed as never),
  output: literals(OutputType as never),
  init: literals(Level as never),
  fiveVolt: ['true', 'false'],
};

const pad = (n: number) => String(n).padStart(5, '0');

export function completions(text: string, offset: number, result: ValidationResult): CompletionEntry[] {
  const at = locate(text, offset);
  if (!at) return [];
  const range = { start: at.start, end: at.end };
  const index = result.index;
  const info = new BoardInfo(result);

  if (at.kind in VALUES) {
    return VALUES[at.kind]!.map((v, i) => ({ label: v, kind: 'value', sortText: pad(i), ...range }));
  }
  if (!index) return [];

  if (at.kind === 'pin' || at.kind === 'reserved') {
    const current = info.signal(at.group, at.name);
    const fn = at.kind === 'pin' ? current?.function : undefined;
    const entries: CompletionEntry[] = index.device.pins
      .filter((p) => p.type === 'io' && index.gpio(p))
      .map((pin, i) => {
        const offers = fn ? info.offers(pin, fn) : true;
        const free = info.isFree(pin.name, current);
        const rank = (offers ? 0 : 2) + (free ? 0 : 1);
        const status = info.status(pin.name, current);
        const detail =
          fn && fn !== TODO
            ? `${offers ? `${fn} ${functionDetail(pin, fn)}`.trim() : `no ${fn}`} · ${status}`
            : status;
        return {
          label: pin.name,
          detail,
          documentation: `Position ${pin.position}`,
          sortText: `${rank}${pad(i)}`,
          kind: 'pin' as const,
          ...range,
        };
      });
    if (at.kind === 'pin')
      entries.push({ label: TODO, detail: 'open decision', sortText: '9', kind: 'value', ...range });
    return entries;
  }

  if (at.kind === 'function') {
    const current = info.signal(at.group, at.name);
    const pin = current?.pin;
    const names = pin ? index.functionsOf(pin) : index.allFunctions();
    const entries: CompletionEntry[] = names.map((fn, i) => {
      const where = info.pinsFor(fn, current);
      return {
        label: fn,
        detail: pin ? functionDetail(pin, fn) : `${where.free.length} free pin(s)`,
        documentation: pin ? undefined : `Pins: ${[...where.free, ...where.used].join(', ')}`,
        sortText: pad(i),
        kind: 'function' as const,
        ...range,
      };
    });
    entries.push({ label: TODO, detail: 'open decision', sortText: '9', kind: 'value', ...range });
    return entries;
  }

  if (at.kind === 'peripheral') {
    return Object.entries(index.device.peripherals ?? {})
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .map(([name, p], i) => ({
        label: name,
        detail: p.type,
        kind: 'peripheral' as const,
        sortText: pad(i),
        ...range,
      }));
  }
  return [];
}
