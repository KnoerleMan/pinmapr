import {
  isMap,
  isPair,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  type Document,
  type Node,
  type Pair,
} from 'yaml';
import type { Position, Range } from './diagnostics';

export type YamlPath = readonly (string | number)[];

/** A parsed YAML text with helpers to map paths to source ranges. */
export class SourceDoc {
  readonly doc: Document.Parsed;
  readonly lines = new LineCounter();

  constructor(readonly text: string) {
    this.doc = parseDocument(text, { lineCounter: this.lines, prettyErrors: false, uniqueKeys: true });
  }

  position(offset: number): Position {
    const clamped = Math.max(0, Math.min(offset, this.text.length));
    const { line, col } = this.lines.linePos(clamped);
    return { line, column: col, offset: clamped };
  }

  range(start: number, end: number): Range {
    return { start: this.position(start), end: this.position(end) };
  }

  /** Pair at `path` (last element is the key), or undefined. */
  pair(path: YamlPath): Pair<Node, Node | null> | undefined {
    if (path.length === 0) return undefined;
    const parent = path.length === 1 ? this.doc.contents : this.node(path.slice(0, -1));
    if (!isMap(parent)) return undefined;
    const key = path[path.length - 1];
    return parent.items.find((p) => isScalar(p.key) && p.key.value === key) as
      Pair<Node, Node | null> | undefined;
  }

  /** Value node at `path`. */
  node(path: YamlPath): Node | undefined {
    let current: unknown = this.doc.contents;
    for (const key of path) {
      if (isMap(current)) {
        const p = current.items.find((it) => isScalar(it.key) && it.key.value === key);
        current = p?.value ?? undefined;
      } else if (isSeq(current) && typeof key === 'number') {
        current = current.items[key];
      } else return undefined;
      if (current === undefined || current === null) return undefined;
    }
    return current as Node;
  }

  /** Range of the key at `path` (falls back to the value, then to the closest existing parent). */
  keyRange(path: YamlPath): Range {
    for (let n = path.length; n > 0; n--) {
      const pair = this.pair(path.slice(0, n));
      const key = pair?.key as Node | undefined;
      if (key?.range) return this.range(key.range[0], key.range[1]);
    }
    return this.range(0, 0);
  }

  /** Range of the value at `path` (falls back to its key, then to the closest existing parent). */
  valueRange(path: YamlPath): Range {
    const node = this.node(path);
    if (node?.range) return this.range(node.range[0], node.range[1]);
    return this.keyRange(path);
  }
}

export { isMap, isPair, isScalar, isSeq };
