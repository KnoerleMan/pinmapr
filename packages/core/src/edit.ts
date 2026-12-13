import type { EditOperation } from '@pinmapr/model';
import { isMap, isScalar, stringify, type Node, type Pair, type YAMLMap } from 'yaml';
import { SourceDoc, type YamlPath } from './yaml-doc';

/** A replacement in the original text (offsets refer to the text before any edit). */
export interface TextEdit {
  offset: number;
  length: number;
  text: string;
}

export class EditError extends Error {}

/** Apply non-overlapping edits computed against the same original text. */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.offset - a.offset || b.length - a.length);
  let out = text;
  let limit = Infinity;
  for (const e of sorted) {
    if (e.offset + e.length > limit) throw new EditError('overlapping edits');
    out = out.slice(0, e.offset) + e.text + out.slice(e.offset + e.length);
    limit = e.offset;
  }
  return out;
}

export type Value = string | number | boolean | { [key: string]: Value };

const FLOW_UNSAFE = /[,[\]{}]/;

/** Format a scalar for insertion. Plain where YAML allows, quoted otherwise. */
export function formatScalar(value: string | number | boolean, flow: boolean): string {
  if (typeof value !== 'string') return String(value);
  // Also quote YAML 1.1 booleans so that 1.1 parsers (e.g. PyYAML in external generators) agree.
  if (/^(y|n|yes|no|on|off|true|false|null|~)$/i.test(value)) return JSON.stringify(value);
  const text = stringify(value, { lineWidth: 0 }).trimEnd();
  if (flow && !text.startsWith('"') && !text.startsWith("'") && FLOW_UNSAFE.test(value))
    return JSON.stringify(value);
  return text;
}

function formatFlow(value: Value): string {
  if (typeof value !== 'object') return formatScalar(value, true);
  const items = Object.entries(value).map(([k, v]) => `${formatScalar(k, true)}: ${formatFlow(v)}`);
  return items.length ? `{ ${items.join(', ')} }` : '{}';
}

/** Lines of a block mapping at `indent`. Objects at `flowDepth` (0 = this level) become flow maps. */
function formatBlock(
  value: Record<string, Value>,
  indent: string,
  flowDepth: number,
  step: string,
): string[] {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    const key = formatScalar(k, false);
    if (typeof v === 'object' && flowDepth > 0 && Object.keys(v).length > 0) {
      lines.push(`${indent}${key}:`, ...formatBlock(v, indent + step, flowDepth - 1, step));
    } else {
      lines.push(`${indent}${key}: ${typeof v === 'object' ? formatFlow(v) : formatScalar(v, false)}`);
    }
  }
  return lines;
}

export class BoardEditor {
  readonly source: SourceDoc;
  readonly edits: TextEdit[] = [];

  constructor(readonly text: string) {
    this.source = new SourceDoc(text);
    if (this.source.doc.errors.length) throw new EditError('the board file has YAML syntax errors');
  }

  get indentStep(): string {
    const m = /^\n?( +)\S/m.exec(this.text.slice(this.text.indexOf('\n')));
    return m ? ' '.repeat(Math.min(m[1]!.length, 4)) : '  ';
  }

  private lineStart(offset: number): number {
    return this.text.lastIndexOf('\n', offset - 1) + 1;
  }

  private lineEnd(offset: number): number {
    const i = this.text.indexOf('\n', offset);
    return i < 0 ? this.text.length : i;
  }

  private column(offset: number): number {
    return offset - this.lineStart(offset);
  }

  private map(path: YamlPath): YAMLMap<Node, Node | null> | undefined {
    const node = path.length === 0 ? this.source.doc.contents : this.source.node(path);
    return isMap(node) ? (node as YAMLMap<Node, Node | null>) : undefined;
  }

  /** End offset of a pair's content (excluding a trailing newline of block nodes). */
  private pairEnd(pair: Pair<Node, Node | null>): number {
    const end = pair.value?.range?.[1] ?? (pair.key as Node).range![1];
    return end > 0 && this.text[end - 1] === '\n' ? end - 1 : end;
  }

  /** Set a value; creates missing keys (and parents) as needed. */
  set(path: YamlPath, value: Value): this {
    const node = this.source.node(path);
    if (node && isScalar(node) && typeof value !== 'object') {
      const flow = this.inFlow(path);
      if (node.value === value) return this;
      this.edits.push({
        offset: node.range![0],
        length: node.range![1] - node.range![0],
        text: formatScalar(value, flow),
      });
      return this;
    }
    if (node) throw new EditError(`cannot replace the non-scalar value at ${path.join('.')}`);
    return this.insert(path.slice(0, -1), String(path[path.length - 1]), value);
  }

  private inFlow(path: YamlPath): boolean {
    const parent = this.map(path.slice(0, -1));
    return Boolean(parent?.flow);
  }

  /** Insert `key: value` as the last entry of the mapping at `parentPath` (created if missing). */
  insert(parentPath: YamlPath, key: string, value: Value): this {
    const parent = this.map(parentPath);
    if (!parent) {
      if (parentPath.length === 0) throw new EditError('the document is not a mapping');
      if (this.source.node(parentPath) !== undefined) {
        const pair = this.source.pair(parentPath)!;
        const v = pair.value as Node;
        if (isScalar(v) && v.value === null) {
          return this.replaceEmpty(parentPath, { [key]: value });
        }
        throw new EditError(`${parentPath.join('.')} is not a mapping`);
      }
      return this.insert(parentPath.slice(0, -1), String(parentPath[parentPath.length - 1]), {
        [key]: value,
      });
    }
    if (parent.items.some((p) => isScalar(p.key) && p.key.value === key)) {
      throw new EditError(`${[...parentPath, key].join('.')} already exists`);
    }
    if (
      parent.flow &&
      parent.items.length === 0 &&
      parentPath.length > 0 &&
      !this.inFlow(parentPath) &&
      this.signalDepth(parentPath, '') > 0
    ) {
      // `groups: {}` or `reserved: {}` at a level that is normally block style: write a block.
      return this.replaceEmpty(parentPath, { [key]: value });
    }
    if (parent.flow) {
      const close = this.text.lastIndexOf('}', parent.range![1]);
      const entry = `${formatScalar(key, true)}: ${formatFlow(value)}`;
      if (parent.items.length === 0) {
        const open = this.text.lastIndexOf('{', close);
        this.edits.push({ offset: open, length: close - open + 1, text: `{ ${entry} }` });
      } else {
        const last = parent.items[parent.items.length - 1]!;
        this.edits.push({ offset: this.pairEnd(last), length: 0, text: `, ${entry}` });
      }
      return this;
    }
    const step = this.indentStep;
    const items = parent.items;
    const depth = this.signalDepth(parentPath, key);
    if (items.length === 0) throw new EditError(`${parentPath.join('.')} is an empty block mapping`);
    const first = items[0]!;
    const indent = ' '.repeat(this.column((first.key as Node).range![0]));
    const last = items[items.length - 1]!;
    const insertAt = this.lineEnd(this.pairEnd(last));
    const lines =
      typeof value === 'object' && depth > 0
        ? [`${indent}${formatScalar(key, false)}:`, ...formatBlock(value, indent + step, depth - 1, step)]
        : formatBlock({ [key]: value }, indent, depth, step);
    const blank = this.blankLineBetween(items) ? '\n' : '';
    this.edits.push({ offset: insertAt, length: 0, text: `\n${blank}${lines.join('\n')}` });
    return this;
  }

  /** `key:` with an empty value → `key:` followed by a block. */
  private replaceEmpty(path: YamlPath, value: Record<string, Value>): this {
    const pair = this.source.pair(path)!;
    const keyNode = pair.key as Node;
    const indent = ' '.repeat(this.column(keyNode.range![0])) + this.indentStep;
    const colon = this.text.indexOf(':', keyNode.range![1]);
    const end = this.lineEnd(colon);
    const lines = formatBlock(value, indent, this.signalDepth(path, '') - 1, this.indentStep);
    const rest = this.text.slice(colon + 1, end);
    const comment = /\s*#.*$/.exec(rest)?.[0] ?? '';
    this.edits.push({ offset: colon + 1, length: end - colon - 1, text: `${comment}\n${lines.join('\n')}` });
    return this;
  }

  /** How many mapping levels below `parentPath.key` are written as block style (signals stay flow). */
  private signalDepth(parentPath: YamlPath, key: string): number {
    const path = [...parentPath, key].filter((p) => p !== '');
    // groups.<g>.signals.<s> is a flow map; everything above is block.
    if (path[0] === 'groups') return Math.max(0, 4 - path.length);
    return 5;
  }

  private blankLineBetween(items: Pair<Node, Node | null>[]): boolean {
    if (items.length < 2) return false;
    const a = items[items.length - 2]!;
    const b = items[items.length - 1]!;
    const between = this.text.slice(this.pairEnd(a), (b.key as Node).range![0]);
    return /\n[ \t]*\n/.test(between);
  }

  /** Remove a key with its value (and comment lines directly above it in block style). */
  delete(path: YamlPath): this {
    const pair = this.source.pair(path);
    if (!pair) return this;
    const parent = this.map(path.slice(0, -1))!;
    const keyStart = (pair.key as Node).range![0];
    const end = this.pairEnd(pair);
    if (parent.flow) {
      const index = parent.items.indexOf(pair);
      if (parent.items.length === 1) {
        this.edits.push({ offset: keyStart, length: end - keyStart, text: '' });
      } else if (index < parent.items.length - 1) {
        const next = (parent.items[index + 1]!.key as Node).range![0];
        this.edits.push({ offset: keyStart, length: next - keyStart, text: '' });
      } else {
        const prevEnd = this.pairEnd(parent.items[index - 1]!);
        this.edits.push({ offset: prevEnd, length: end - prevEnd, text: '' });
      }
      if (parent.items.length === 1) {
        const open = this.text.lastIndexOf('{', keyStart);
        const close = this.text.indexOf('}', end);
        this.edits.pop();
        this.edits.push({ offset: open, length: close - open + 1, text: '{}' });
      }
      return this;
    }
    let start = this.lineStart(keyStart);
    const indent = keyStart - start;
    // Comment lines directly above, at the same indentation, belong to the entry.
    while (start > 0) {
      const prevStart = this.lineStart(start - 1);
      const line = this.text.slice(prevStart, start - 1);
      if (/^\s*#/.test(line) && line.length - line.trimStart().length === indent) start = prevStart;
      else break;
    }
    let stop = this.lineEnd(end);
    if (stop < this.text.length) stop += 1;
    if (parent.items.length === 1 && path.length > 1) {
      // The mapping becomes empty: write `{}` so the file stays schema-valid.
      const parentPair = this.source.pair(path.slice(0, -1))!;
      const colon = this.text.indexOf(':', (parentPair.key as Node).range![1]);
      const lineEndAfterColon = this.lineEnd(colon);
      this.edits.push({
        offset: colon + 1,
        length: lineEndAfterColon - colon - 1,
        text: ` {}${/\s*#.*$/.exec(this.text.slice(colon + 1, lineEndAfterColon))?.[0] ?? ''}`,
      });
      start = Math.max(start, lineEndAfterColon + 1);
    }
    this.edits.push({ offset: start, length: stop - start, text: '' });
    return this;
  }

  /** Rename the key of an existing entry (the value, comments and position stay). */
  renameKey(path: YamlPath, to: string): this {
    const pair = this.source.pair(path);
    if (!pair) throw new EditError(`${path.join('.')} does not exist`);
    const last = String(path[path.length - 1]);
    if (last === to) return this;
    if (this.source.node([...path.slice(0, -1), to]) !== undefined) {
      throw new EditError(`${[...path.slice(0, -1), to].join('.')} already exists`);
    }
    const key = pair.key as Node;
    this.edits.push({
      offset: key.range![0],
      length: key.range![1] - key.range![0],
      text: formatScalar(to, this.inFlow(path)),
    });
    return this;
  }

  /**
   * Move the entry at `path` (with the comment lines directly above it) to the end of the block
   * mapping at `toParent`, re-indented. Falls back to delete + insert of the value (comments inside
   * the entry are lost) when either side is not a non-empty block mapping.
   */
  moveEntry(path: YamlPath, toParent: YamlPath, value: Value): this {
    const pair = this.source.pair(path);
    if (!pair) throw new EditError(`${path.join('.')} does not exist`);
    const key = String(path[path.length - 1]);
    const from = this.map(path.slice(0, -1))!;
    const target = this.map(toParent);
    if (from.flow || !target || target.flow || target.items.length === 0) {
      this.delete(path);
      return this.insert(toParent, key, value);
    }
    if (target.items.some((p) => isScalar(p.key) && p.key.value === key)) {
      throw new EditError(`${[...toParent, key].join('.')} already exists`);
    }
    const keyStart = (pair.key as Node).range![0];
    let start = this.lineStart(keyStart);
    const indent = keyStart - start;
    while (start > 0) {
      const prevStart = this.lineStart(start - 1);
      const line = this.text.slice(prevStart, start - 1);
      if (/^\s*#/.test(line) && line.length - line.trimStart().length === indent) start = prevStart;
      else break;
    }
    const chunk = this.text.slice(start, this.lineEnd(this.pairEnd(pair)));
    const targetIndent = this.column((target.items[0]!.key as Node).range![0]);
    const delta = targetIndent - indent;
    const moved = chunk
      .split('\n')
      .map((l) =>
        delta >= 0 ? ' '.repeat(delta) + l : l.slice(Math.min(-delta, l.length - l.trimStart().length)),
      )
      .join('\n');
    const last = target.items[target.items.length - 1]!;
    this.delete(path);
    this.edits.push({ offset: this.lineEnd(this.pairEnd(last)), length: 0, text: `\n${moved}` });
    return this;
  }

  result(): { text: string; edits: TextEdit[] } {
    return { text: applyEdits(this.text, this.edits), edits: [...this.edits] };
  }
}

// --- board operations ----------------------------------------------------------------------------

export type { SignalProperty } from '@pinmapr/model';
/** A targeted board edit (schema in `@pinmapr/model`, shared with the editor webview). */
export type BoardOperation = EditOperation;

const signalPath = (group: string, name: string) => ['groups', group, 'signals', name];

/** One edit that turns `a` into `b` (common prefix and suffix kept). */
function minimalEdit(a: string, b: string): TextEdit {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    end++;
  return { offset: start, length: a.length - start - end, text: b.slice(start, b.length - end) };
}

/** The value at `path` as plain data, for re-inserting it elsewhere. */
function plain(src: SourceDoc, path: string[]): Value {
  const node = src.node(path);
  return (node as { toJSON(): Value }).toJSON();
}

/** Compute the minimal text edits for a board operation. */
export function editBoard(text: string, operation: BoardOperation): { text: string; edits: TextEdit[] } {
  const ed = new BoardEditor(text);
  const src = ed.source;
  switch (operation.op) {
    case 'assignSignal': {
      const path = signalPath(operation.group, operation.name);
      if (src.node(path)) {
        ed.set([...path, 'pin'], operation.pin).set([...path, 'function'], operation.function);
        for (const [k, v] of Object.entries(operation.properties ?? {}))
          if (v !== undefined) ed.set([...path, k], v);
      } else {
        const value: Record<string, Value> = { pin: operation.pin, function: operation.function };
        for (const [k, v] of Object.entries(operation.properties ?? {})) if (v !== undefined) value[k] = v;
        ed.insert(path.slice(0, -1), operation.name, value);
      }
      break;
    }
    case 'moveSignal': {
      const path = signalPath(operation.group, operation.name);
      if (!src.node(path)) throw new EditError(`signal ${operation.group}.${operation.name} does not exist`);
      ed.set([...path, 'pin'], operation.pin);
      break;
    }
    case 'removeSignal':
      if (!src.node(signalPath(operation.group, operation.name))) {
        throw new EditError(`signal ${operation.group}.${operation.name} does not exist`);
      }
      ed.delete(signalPath(operation.group, operation.name));
      break;
    case 'changePeripheral': {
      const gPath = ['groups', operation.group];
      if (!src.node(gPath)) throw new EditError(`group ${operation.group} does not exist`);
      const old = src.node([...gPath, 'peripheral']);
      const oldName = old && isScalar(old) ? String(old.value) : undefined;
      if (operation.peripheral === null) ed.delete([...gPath, 'peripheral']);
      else if (oldName === undefined) {
        // Insert `peripheral:` as the first key of the group so it reads naturally.
        const group = src.node(gPath) as YAMLMap<Node, Node | null>;
        const first = group.items[0]!;
        const keyStart = (first.key as Node).range![0];
        if (group.flow)
          ed.edits.push({
            offset: keyStart,
            length: 0,
            text: `peripheral: ${formatScalar(operation.peripheral, true)}, `,
          });
        else {
          const indent = ' '.repeat(keyStart - (text.lastIndexOf('\n', keyStart - 1) + 1));
          ed.edits.push({
            offset: keyStart,
            length: 0,
            text: `peripheral: ${formatScalar(operation.peripheral, false)}\n${indent}`,
          });
        }
      } else ed.set([...gPath, 'peripheral'], operation.peripheral);
      if (oldName && operation.peripheral) {
        const signals = src.node([...gPath, 'signals']);
        if (isMap(signals)) {
          for (const pair of signals.items) {
            const name = isScalar(pair.key) ? String(pair.key.value) : '';
            const fn = src.node([...gPath, 'signals', name, 'function']);
            if (fn && isScalar(fn) && typeof fn.value === 'string' && fn.value.startsWith(`${oldName}_`)) {
              ed.set(
                [...gPath, 'signals', name, 'function'],
                operation.peripheral + fn.value.slice(oldName.length),
              );
            }
          }
        }
      }
      break;
    }
    case 'setProperty': {
      const path = signalPath(operation.group, operation.name);
      if (!src.node(path)) throw new EditError(`signal ${operation.group}.${operation.name} does not exist`);
      if (operation.value === null) ed.delete([...path, operation.property]);
      else ed.set([...path, operation.property], operation.value);
      break;
    }
    case 'setIgnore': {
      const path = [...signalPath(operation.group, operation.name), 'ignore', operation.rule];
      if (operation.reason === null) {
        const ignore = src.node(path.slice(0, -1));
        if (isMap(ignore) && ignore.items.length === 1) ed.delete(path.slice(0, -1));
        else ed.delete(path);
      } else ed.set(path, operation.reason);
      break;
    }
    case 'setReserved':
      if (operation.reason === null) {
        const reserved = src.node(['reserved']);
        if (isMap(reserved) && reserved.items.length === 1) ed.delete(['reserved']);
        else ed.delete(['reserved', operation.pin]);
      } else ed.set(['reserved', operation.pin], operation.reason);
      break;
    case 'setDevice':
      ed.set(['device', operation.field], operation.value);
      break;
    case 'renameSignal':
      ed.renameKey(signalPath(operation.group, operation.name), operation.to);
      break;
    case 'renameGroup':
      ed.renameKey(['groups', operation.group], operation.to);
      break;
    case 'addGroup': {
      if (src.node(['groups', operation.group]) !== undefined) {
        throw new EditError(`group ${operation.group} already exists`);
      }
      const value: Record<string, Value> = {};
      if (operation.peripheral) value['peripheral'] = operation.peripheral;
      if (operation.note) value['note'] = operation.note;
      value['signals'] = {};
      ed.insert(['groups'], operation.group, value);
      break;
    }
    case 'moveSignalToGroup': {
      const path = signalPath(operation.group, operation.name);
      if (src.node(path) === undefined)
        throw new EditError(`signal ${operation.group}.${operation.name} does not exist`);
      if (operation.to === operation.group) break;
      if (src.node(['groups', operation.to]) === undefined) {
        // A new group: create it with the signal (no peripheral; the user may set one). Two passes,
        // because deleting the last signal of the file and appending the group touch the same spot.
        const value = plain(src, path);
        const first = new BoardEditor(text).delete(path).result().text;
        const second = new BoardEditor(first)
          .insert(['groups'], operation.to, { signals: { [operation.name]: value } })
          .result().text;
        return { text: second, edits: [minimalEdit(text, second)] };
      }
      if (src.node([...signalPath(operation.to, operation.name)]) !== undefined) {
        throw new EditError(`group ${operation.to} already has a signal ${operation.name}`);
      }
      ed.moveEntry(path, ['groups', operation.to, 'signals'], plain(src, path));
      break;
    }
    case 'setDefault':
      if (operation.value === null) {
        const defaults = src.node(['defaults']);
        if (isMap(defaults) && defaults.items.length === 1 && src.node(['defaults', operation.property]))
          ed.delete(['defaults']);
        else ed.delete(['defaults', operation.property]);
      } else if (src.node(['defaults']) === undefined) {
        // `defaults:` goes after `device:`, where the format expects it.
        const device = src.pair(['device']);
        if (!device) throw new EditError('the board has no device section');
        const end = text.indexOf('\n', (device.value as Node).range![1] - 1);
        const at = end < 0 ? text.length : end + 1;
        const step = ed.indentStep;
        ed.edits.push({
          offset: at,
          length: 0,
          text: `\ndefaults:\n${step}${operation.property}: ${formatScalar(operation.value, false)}\n`,
        });
      } else ed.set(['defaults', operation.property], operation.value);
      break;
    case 'removeGroup':
      if (src.node(['groups', operation.group]) === undefined) {
        throw new EditError(`group ${operation.group} does not exist`);
      }
      ed.delete(['groups', operation.group]);
      break;
    case 'setGroupNote': {
      const gPath = ['groups', operation.group];
      if (src.node(gPath) === undefined) throw new EditError(`group ${operation.group} does not exist`);
      if (operation.note === null) ed.delete([...gPath, 'note']);
      else if (src.node([...gPath, 'note']) !== undefined) ed.set([...gPath, 'note'], operation.note);
      else {
        // Insert before `signals:` so the note reads as part of the group header.
        const group = src.node(gPath) as YAMLMap<Node, Node | null>;
        const signals = group.items.find((p) => isScalar(p.key) && p.key.value === 'signals');
        const keyStart = ((signals ?? group.items[0])!.key as Node).range![0];
        const entry = `note: ${formatScalar(operation.note, group.flow ?? false)}`;
        if (group.flow) ed.edits.push({ offset: keyStart, length: 0, text: `${entry}, ` });
        else {
          const indent = ' '.repeat(keyStart - (text.lastIndexOf('\n', keyStart - 1) + 1));
          ed.edits.push({ offset: keyStart, length: 0, text: `${entry}\n${indent}` });
        }
      }
      break;
    }
  }
  return ed.result();
}
