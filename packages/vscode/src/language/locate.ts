import { isMap, isScalar, parseDocument, type Node, type Pair, type YAMLMap } from 'yaml';

/** What the cursor is on in a board file. */
export type FieldKind =
  | 'pin'
  | 'function'
  | 'pull'
  | 'speed'
  | 'output'
  | 'init'
  | 'fiveVolt'
  | 'note'
  | 'peripheral'
  | 'reserved'
  | 'part';

export interface Location {
  kind: FieldKind;
  /** Group and signal name for signal fields; group only for `peripheral`. */
  group?: string;
  name?: string;
  /** Range of the current value (empty at the cursor if there is no value yet). */
  start: number;
  end: number;
  /** Current value text (unquoted). */
  value: string;
}

const SIGNAL_FIELDS = new Set<FieldKind>([
  'pin',
  'function',
  'pull',
  'speed',
  'output',
  'init',
  'fiveVolt',
  'note',
]);

type AnyPair = Pair<unknown, unknown>;

const keyOf = (pair: AnyPair): string | undefined =>
  isScalar(pair.key) && pair.key.value !== null ? String(pair.key.value) : undefined;

/** `offset` is inside `r`, or only blanks on the same line separate it from the end of `r`. */
const within = (text: string, offset: number, r: [number, number] | undefined): r is [number, number] =>
  !!r && offset >= r[0] && (offset <= r[1] || /^[ \t]*$/.test(text.slice(r[1], offset)));

const rangeOf = (node: unknown): [number, number] | undefined => {
  const r = (node as Node | null)?.range;
  return r ? [r[0], r[1]] : undefined;
};

interface Hit {
  key: string;
  /** The cursor is on the key, not the value. */
  onKey: boolean;
  start: number;
  end: number;
  value: string;
  pair: AnyPair;
}

/** The pair of `map` whose key or value contains `offset` (or whose empty value follows the cursor). */
function pairAt(map: YAMLMap, text: string, offset: number): Hit | undefined {
  for (const item of map.items as AnyPair[]) {
    const key = keyOf(item);
    const kr = rangeOf(item.key);
    if (key === undefined || !kr) continue;
    if (offset >= kr[0] && offset <= kr[1]) {
      return { key, onKey: true, start: kr[0], end: kr[1], value: key, pair: item };
    }
    const vr = rangeOf(item.value);
    if (vr && offset >= vr[0] && offset <= vr[1] && vr[1] > vr[0]) {
      const value = isScalar(item.value) && item.value.value !== null ? String(item.value.value) : '';
      return { key, onKey: false, start: vr[0], end: vr[1], value, pair: item };
    }
    // `key: ` with the cursor after the colon and nothing typed yet.
    if ((!vr || vr[1] === vr[0]) && offset > kr[1] && /^[ \t]*:[ \t]*$/.test(text.slice(kr[1], offset))) {
      return { key, onKey: false, start: offset, end: offset, value: '', pair: item };
    }
  }
  return undefined;
}

export function locate(text: string, offset: number): Location | undefined {
  const doc = parseDocument(text, { keepSourceTokens: false });
  const root = doc.contents;
  if (!isMap(root)) return undefined;
  for (const item of root.items as AnyPair[]) {
    const key = keyOf(item);
    const vr = rangeOf(item.value);
    if (!key || !within(text, offset, vr) || !isMap(item.value)) continue;
    if (key === 'device') {
      const hit = pairAt(item.value, text, offset);
      if (hit && !hit.onKey && hit.key === 'part')
        return { kind: 'part', start: hit.start, end: hit.end, value: hit.value };
    }
    if (key === 'reserved') {
      const hit = pairAt(item.value, text, offset);
      if (hit?.onKey) return { kind: 'reserved', start: hit.start, end: hit.end, value: hit.value };
    }
    if (key === 'groups') {
      for (const g of item.value.items as AnyPair[]) {
        const group = keyOf(g);
        const gr = rangeOf(g.value);
        if (!group || !within(text, offset, gr) || !isMap(g.value)) continue;
        const hit = pairAt(g.value, text, offset);
        if (!hit) return undefined;
        if (hit.key === 'peripheral' && !hit.onKey) {
          return { kind: 'peripheral', group, start: hit.start, end: hit.end, value: hit.value };
        }
        if (hit.key !== 'signals' || !isMap(hit.pair.value)) return undefined;
        for (const sp of hit.pair.value.items as AnyPair[]) {
          const name = keyOf(sp);
          const sr = rangeOf(sp.value);
          if (!name || !within(text, offset, sr) || !isMap(sp.value)) continue;
          const field = pairAt(sp.value, text, offset);
          if (!field || field.onKey || !SIGNAL_FIELDS.has(field.key as FieldKind)) return undefined;
          return {
            kind: field.key as FieldKind,
            group,
            name,
            start: field.start,
            end: field.end,
            value: field.value,
          };
        }
      }
    }
  }
  return undefined;
}
