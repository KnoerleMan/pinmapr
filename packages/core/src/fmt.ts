// Canonical key order of board files (`pinmapr fmt`). Only the fixed keys of the format are ordered;
// groups, signals, reserved pins and ignore entries keep the user's order. Fixing moves whole entries
// (with the comment lines above them) as text, so nothing else of the file changes.
import { isMap, isScalar, type Node, type Pair, type YAMLMap } from 'yaml';
import { SourceDoc } from './yaml-doc';

/** `init` right after `function`: "GPIO_Output, starting high" reads as one thought. */
const SIGNAL_KEYS = ['pin', 'function', 'init', 'pull', 'speed', 'output', 'fiveVolt', 'note', 'ignore'];

/** Expected key order of the mapping at a path (`*` matches any name), or undefined if free. */
function orderFor(path: readonly string[]): string[] | undefined {
  const p = path.join('.');
  if (p === '') return ['schema', 'board', 'device', 'defaults', 'reserved', 'groups'];
  if (p === 'board') return ['name', 'revision', 'designator', 'description'];
  if (p === 'device') return ['part', 'pack', 'integrity'];
  if (p === 'defaults') return ['pull', 'speed', 'output'];
  if (path.length === 2 && path[0] === 'groups') return ['peripheral', 'note', 'signals'];
  if (path.length === 4 && path[0] === 'groups' && path[2] === 'signals') return SIGNAL_KEYS;
  return undefined;
}

export interface OrderFinding {
  /** Dotted path of the mapping, e.g. `groups.imu_spi.signals.cs` (empty for the top level). */
  path: string;
  /** 1-based line of the first key out of order. */
  line: number;
  /** Keys as written. */
  actual: string[];
  /** Keys in canonical order. */
  expected: string[];
}

interface MapAt {
  path: string[];
  map: YAMLMap<Node, Node | null>;
}

const keyOf = (pair: Pair<Node, Node | null>) => (isScalar(pair.key) ? String(pair.key.value) : '');

function maps(src: SourceDoc): MapAt[] {
  const out: MapAt[] = [];
  const walk = (node: unknown, path: string[]) => {
    if (!isMap(node)) return;
    out.push({ path, map: node as YAMLMap<Node, Node | null> });
    for (const pair of (node as YAMLMap<Node, Node | null>).items) walk(pair.value, [...path, keyOf(pair)]);
  };
  walk(src.doc.contents, []);
  return out;
}

/** Stable sort by the canonical rank; unknown keys keep their place after the known ones. */
function sortedKeys(keys: string[], order: string[]): string[] {
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
  return keys
    .map((k, i) => ({ k, i }))
    .sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i)
    .map((x) => x.k);
}

/** Mappings whose keys are not in canonical order. Empty when the text does not parse. */
export function checkOrder(text: string): OrderFinding[] {
  const src = new SourceDoc(text);
  if (src.doc.errors.length) return [];
  const findings: OrderFinding[] = [];
  for (const { path, map } of maps(src)) {
    const order = orderFor(path);
    if (!order) continue;
    const actual = map.items.map(keyOf);
    const expected = sortedKeys(actual, order);
    const first = actual.findIndex((k, i) => k !== expected[i]);
    if (first < 0) continue;
    const key = map.items[first]!.key as Node;
    findings.push({
      path: path.join('.'),
      line: src.position(key.range![0]).line,
      actual,
      expected,
    });
  }
  return findings;
}

export class FormatError extends Error {}

/** Reorder one mapping as text. */
function reorder(text: string, src: SourceDoc, map: YAMLMap<Node, Node | null>, expected: string[]): string {
  const items = map.items;
  const byKey = new Map(items.map((p) => [keyOf(p), p]));
  const keyStart = (p: Pair<Node, Node | null>) => (p.key as Node).range![0];
  const valueEnd = (p: Pair<Node, Node | null>) => {
    const end = p.value?.range?.[1] ?? (p.key as Node).range![1];
    return end > 0 && text[end - 1] === '\n' ? end - 1 : end;
  };
  if (map.flow) {
    const start = keyStart(items[0]!);
    const end = valueEnd(items[items.length - 1]!);
    if (/[#\n]/.test(text.slice(start, end))) {
      throw new FormatError(
        `line ${src.position(start).line}: a flow mapping with comments or line breaks; reorder it by hand`,
      );
    }
    const parts = expected.map((k) => text.slice(keyStart(byKey.get(k)!), valueEnd(byKey.get(k)!)));
    return text.slice(0, start) + parts.join(', ') + text.slice(end);
  }
  const lineStart = (o: number) => text.lastIndexOf('\n', o - 1) + 1;
  const lineEnd = (o: number) => {
    const i = text.indexOf('\n', o);
    return i < 0 ? text.length : i + 1;
  };
  // Each entry starts at its first comment line directly above (same indentation). Comments above
  // the first entry stay where they are: they head the mapping (or the file).
  const starts = items.map((p, i) => {
    let start = lineStart(keyStart(p));
    if (i === 0) return start;
    const indent = keyStart(p) - start;
    while (start > 0) {
      const prev = lineStart(start - 1);
      const line = text.slice(prev, start - 1);
      if (/^\s*#/.test(line) && line.length - line.trimStart().length === indent) start = prev;
      else break;
    }
    return start;
  });
  const end = lineEnd(valueEnd(items[items.length - 1]!));
  // Chunks without their trailing blank lines; the gaps stay where they are.
  const chunks = new Map<string, string>();
  const gaps: string[] = [];
  items.forEach((p, i) => {
    const raw = text.slice(starts[i]!, i + 1 < items.length ? starts[i + 1]! : end);
    const body = raw.replace(/(\n[ \t]*)+$/, '\n');
    chunks.set(keyOf(p), body.endsWith('\n') ? body : `${body}\n`);
    gaps.push(raw.slice(body.length));
  });
  const block = expected.map((k, i) => chunks.get(k)! + gaps[i]!).join('');
  const original = text.slice(starts[0]!, end);
  // Keep a missing final newline missing.
  const fixed = original.endsWith('\n') ? block : block.replace(/\n$/, '');
  return text.slice(0, starts[0]!) + fixed + text.slice(end);
}

/** The text with every fixed key in canonical order (unchanged if it already is). */
export function formatOrder(text: string): string {
  if (text.includes('\r\n')) return formatOrder(text.replace(/\r\n/g, '\n')).replace(/\n/g, '\r\n');
  let out = text;
  // One mapping per pass: moving a parent entry would invalidate the offsets of its children.
  for (let guard = 0; guard < 1000; guard++) {
    const src = new SourceDoc(out);
    if (src.doc.errors.length) throw new FormatError('the file has YAML syntax errors');
    const next = maps(src).find(({ path, map }) => {
      const order = orderFor(path);
      if (!order) return false;
      const actual = map.items.map(keyOf);
      return sortedKeys(actual, order).some((k, i) => k !== actual[i]);
    });
    if (!next) return out;
    out = reorder(out, src, next.map, sortedKeys(next.map.items.map(keyOf), orderFor(next.path)!));
  }
  throw new FormatError('could not reach a stable key order');
}
