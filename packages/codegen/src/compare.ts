/** Per-pin comparison of two C++ headers in the `cpp-header` style (`using PA9 = mcal::gpio::Kind<...>;`). */

export interface HeaderPin {
  pin: string;
  kind: string;
  args: string[];
  line: number;
}

export interface PinDifference {
  pin: string;
  status: 'removed' | 'added' | 'changed';
  old?: HeaderPin;
  new?: HeaderPin;
  /** Changed template arguments (status `changed`). */
  fields?: { name: string; old: string; new: string }[];
  accepted?: string;
}

const FIELD_NAMES: Record<string, string[]> = {
  AlternatePin: ['port', 'index', 'speed', 'type', 'pull', 'af'],
  OutputPin: ['port', 'index', 'speed', 'type', 'pull', 'level'],
  InputPin: ['port', 'index', 'pull'],
  AnalogPin: ['port', 'index'],
};

function splitArgs(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const c of text) {
    if (c === '<') depth++;
    if (c === '>') depth--;
    if (c === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  // Normalize: no whitespace, no namespace qualifiers, no integer suffixes.
  return out.map((a) =>
    a
      .replace(/\s+/g, '')
      .replace(/^(::)?(\w+::)*(?=\w+::\w+$)/, '')
      .replace(/^(\d+)[uU]?[lL]*$/, '$1'),
  );
}

export function parseHeaderPins(text: string): Map<string, HeaderPin> {
  const pins = new Map<string, HeaderPin>();
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  // Join continuation lines of multi-line declarations.
  let buffer = '';
  let start = 0;
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    if (!buffer) start = i + 1;
    buffer += ` ${code}`;
    if (!/;/.test(code) && /\busing\b/.test(buffer)) return;
    const m = /\busing\s+(\w+)\s*=\s*(?:::)?(?:\w+::)*(\w+)\s*<(.*)>\s*;/.exec(buffer);
    if (m) pins.set(m[1]!, { pin: m[1]!, kind: m[2]!, args: splitArgs(m[3]!), line: start });
    buffer = '';
  });
  return pins;
}

export function compareHeaders(
  oldText: string,
  newText: string,
  accepted: Record<string, string> = {},
): PinDifference[] {
  const a = parseHeaderPins(oldText);
  const b = parseHeaderPins(newText);
  const pins = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) =>
    x.localeCompare(y, 'en', { numeric: true }),
  );
  const diffs: PinDifference[] = [];
  for (const pin of pins) {
    const o = a.get(pin);
    const n = b.get(pin);
    let diff: PinDifference | undefined;
    if (o && !n) diff = { pin, status: 'removed', old: o };
    else if (!o && n) diff = { pin, status: 'added', new: n };
    else if (o && n) {
      if (o.kind !== n.kind)
        diff = {
          pin,
          status: 'changed',
          old: o,
          new: n,
          fields: [{ name: 'kind', old: o.kind, new: n.kind }],
        };
      else {
        const names = FIELD_NAMES[o.kind] ?? [];
        const fields: { name: string; old: string; new: string }[] = [];
        for (let i = 0; i < Math.max(o.args.length, n.args.length); i++) {
          if (o.args[i] !== n.args[i])
            fields.push({ name: names[i] ?? `arg${i + 1}`, old: o.args[i] ?? '', new: n.args[i] ?? '' });
        }
        if (fields.length) diff = { pin, status: 'changed', old: o, new: n, fields };
      }
    }
    if (diff) {
      if (accepted[pin] !== undefined) diff.accepted = accepted[pin];
      diffs.push(diff);
    }
  }
  return diffs;
}

export function formatComparison(
  diffs: PinDifference[],
  oldName: string,
  newName: string,
  pinCount: number,
): string {
  const lines: string[] = [];
  for (const d of diffs) {
    const tag = d.accepted !== undefined ? ` (accepted: ${d.accepted})` : '';
    if (d.status === 'removed') lines.push(`- ${d.pin}: only in ${oldName} (line ${d.old!.line})${tag}`);
    else if (d.status === 'added') lines.push(`+ ${d.pin}: only in ${newName} (line ${d.new!.line})${tag}`);
    else lines.push(`~ ${d.pin}: ${d.fields!.map((f) => `${f.name} ${f.old} -> ${f.new}`).join(', ')}${tag}`);
  }
  const open = diffs.filter((d) => d.accepted === undefined).length;
  const accepted = diffs.length - open;
  lines.push(
    open === 0
      ? `${pinCount} pins compared: no differences${accepted ? ` (${accepted} accepted)` : ''}`
      : `${pinCount} pins compared: ${open} difference(s)${accepted ? `, ${accepted} accepted` : ''}`,
  );
  return lines.join('\n') + '\n';
}
