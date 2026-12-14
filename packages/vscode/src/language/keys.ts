/**
 * Where the cursor is when the user types a *key* (or nothing yet) in a board file: the path of the
 * enclosing mapping and the keys it already has. Text based (indentation and `{…}` on the line), so it
 * also works while the YAML is incomplete and does not parse.
 */
export interface KeyContext {
  /** Keys from the root to the enclosing mapping, e.g. `['groups', 'ui', 'signals', 'led']`. */
  path: string[];
  /** Keys the enclosing mapping already has (without the one being typed). */
  siblings: Set<string>;
  /** Range of the partly typed key, replaced by the completion. */
  start: number;
  end: number;
  /** Inside a flow mapping `{ … }` (insert `key: ` without a line break). */
  flow: boolean;
  /** Indentation of the key (block style), for multi-line inserts. */
  indent: string;
}

const KEY_CHARS = /[A-Za-z0-9_-]/;
const KEY_LINE = /^(\s*)([^\s:#{},][^:#{}]*?)\s*:(?:\s|$)/;

interface Line {
  start: number;
  text: string;
}

function lines(text: string): Line[] {
  const out: Line[] = [];
  let start = 0;
  for (const t of text.split('\n')) {
    out.push({ start, text: t.replace(/\r$/, '') });
    start += t.length + 1;
  }
  return out;
}

const indentOf = (s: string) => /^ */.exec(s)![0].length;
const blank = (s: string) => /^\s*(#.*)?$/.test(s);

/** Keys of the block mappings enclosing line `i` with indentation `indent` (nearest last). */
function ancestors(all: Line[], i: number, indent: number): { path: string[]; parent: number } {
  const path: string[] = [];
  let parent = -1;
  let limit = indent;
  for (let j = i - 1; j >= 0 && limit > 0; j--) {
    const t = all[j]!.text;
    if (blank(t)) continue;
    const ind = indentOf(t);
    if (ind >= limit) continue;
    const m = KEY_LINE.exec(t);
    if (!m) return { path: [], parent: -2 };
    path.unshift(m[2]!.trim());
    if (parent === -1) parent = j;
    limit = ind;
  }
  return { path, parent };
}

/** Keys at indentation `indent` of the block below line `parent` (the whole file for the root). */
function blockSiblings(all: Line[], parent: number, indent: number, skip: number): Set<string> {
  const out = new Set<string>();
  const parentIndent = parent >= 0 ? indentOf(all[parent]!.text) : -1;
  for (let j = parent + 1; j < all.length; j++) {
    const t = all[j]!.text;
    if (blank(t)) continue;
    const ind = indentOf(t);
    if (ind <= parentIndent) break;
    if (ind !== indent || j === skip) continue;
    const m = KEY_LINE.exec(t);
    if (m) out.add(m[2]!.trim());
  }
  return out;
}

/** Positions of the `{` of `s` that are not closed (outside quotes and comments), outermost first. */
function openBraces(s: string): number[] {
  const stack: number[] = [];
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]!))) break;
    else if (c === '{') stack.push(i);
    else if (c === '}') stack.pop();
  }
  return stack;
}

/** The key whose value starts at `{` (`ignore` in `tx: { ignore: {`). */
const ownerOf = (s: string) => /([A-Za-z0-9_-]+)["']?\s*:\s*$/.exec(s)?.[1];

export function keyContext(text: string, offset: number): KeyContext | undefined {
  const all = lines(text);
  const i = all.findIndex(
    (l, k) => offset >= l.start && (k === all.length - 1 || offset < all[k + 1]!.start),
  );
  if (i < 0) return undefined;
  const line = all[i]!;
  const col = offset - line.start;
  const before = line.text.slice(0, col);
  // The word around the cursor is the key being typed.
  let s = col;
  while (s > 0 && KEY_CHARS.test(line.text[s - 1]!)) s--;
  let e = col;
  while (e < line.text.length && KEY_CHARS.test(line.text[e]!)) e++;
  const rest = line.text.slice(e);

  const braces = openBraces(before);
  if (braces.length) {
    const brace = braces.at(-1)!;
    // `name: { pin: PA9, |` – a key after `{` or `,`, not followed by its `:` yet.
    if (!/[{,]\s*$/.test(line.text.slice(brace, s)) || /^\s*:/.test(rest)) return undefined;
    const owners = braces.map((b) => ownerOf(line.text.slice(0, b)));
    if (owners.some((o) => !o)) return undefined;
    // The matching `}` of the innermost open brace (or the end of the line).
    let depth = 0;
    let close = line.text.length;
    for (let k = col; k < line.text.length; k++) {
      const c = line.text[k];
      if (c === '{') depth++;
      else if (c === '}' && depth-- === 0) {
        close = k;
        break;
      }
    }
    const inner = line.text.slice(brace + 1, close).replace(/\{[^{}]*\}/g, '');
    const siblings = new Set<string>();
    for (const m of inner.matchAll(/(?:^|,)\s*([A-Za-z0-9_-]+)\s*:/g)) siblings.add(m[1]!);
    siblings.delete(line.text.slice(s, e));
    const { path, parent } = ancestors(all, i, indentOf(line.text));
    if (parent === -2) return undefined;
    return {
      path: [...path, ...(owners as string[])],
      siblings,
      start: line.start + s,
      end: line.start + e,
      flow: true,
      indent: '',
    };
  }

  // Block style: only indentation and the key so far on the line.
  if (!/^ *$/.test(line.text.slice(0, s)) || !/^\s*(#.*)?$/.test(rest)) return undefined;
  const indent = s;
  const { path, parent } = ancestors(all, i, indent);
  if (parent === -2) return undefined;
  return {
    path,
    siblings: blockSiblings(all, parent, indent, i),
    start: line.start + s,
    end: line.start + e,
    flow: false,
    indent: ' '.repeat(indent),
  };
}
