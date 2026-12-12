import { stringify } from 'yaml';
import { CSV_PROFILE_SCHEMA_ID, type CsvField, type CsvProfile } from '@pinmapr/model';
import { columnLetter, decode, isUtf8, parseCsv, type Encoding } from './csv';

const KEYWORDS: [CsvField, RegExp][] = [
  ['pin', /^(mcu[ _-]?)?(pin|port[ _-]?pin|gpio|pad|ball)( ?(name|nr|no\.?))?$/i],
  ['signal', /(signal|net|bezeichnung|label)/i],
  ['function', /(function|funktion|mode|alternate|^af$)/i],
  ['group', /(block|group|gruppe|module|modul|interface|peripheral)/i],
  ['pull', /pull/i],
  ['speed', /(speed|slew)/i],
  ['output', /(output ?type|otype|driver|od\/pp|pp\/od)/i],
  ['init', /(init|default|level|start)/i],
  ['note', /(comment|kommentar|note|bemerkung|remark|description)/i],
];

export interface ProfileGuess {
  profile: CsvProfile;
  /** Human-readable notes on what was guessed. */
  notes: string[];
}

function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .slice(0, 30);
  let best = ',';
  let bestScore = -1;
  for (const d of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => l.split(d).length - 1).filter((n) => n > 0);
    if (counts.length === 0) continue;
    const freq = new Map<number, number>();
    for (const c of counts) freq.set(c, (freq.get(c) ?? 0) + 1);
    const score = Math.max(...freq.values()) * 100 + Math.max(...counts);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function matchHeader(cells: string[]): Map<CsvField, number> {
  const found = new Map<CsvField, number>();
  cells.forEach((cell, i) => {
    const text = cell.trim();
    if (!text) return;
    for (const [field, re] of KEYWORDS) {
      if (!found.has(field) && re.test(text)) {
        found.set(field, i);
        return;
      }
    }
  });
  return found;
}

const distinct = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

/** Guess a profile from the file content: encoding, delimiter, header row, columns and common value maps. */
export function guessProfile(bytes: Uint8Array): ProfileGuess {
  const notes: string[] = [];
  const encoding: Encoding = isUtf8(bytes) ? 'utf-8' : 'windows-1252';
  notes.push(`encoding: ${encoding}${encoding === 'utf-8' ? '' : ' (not valid UTF-8)'}`);
  const text = decode(bytes, encoding);
  const delimiter = detectDelimiter(text);
  notes.push(`delimiter: ${JSON.stringify(delimiter)}`);
  const rows = parseCsv(text, delimiter);

  let headerIdx = rows.findIndex((r) => r.some((c) => c.trim() !== ''));
  let columns = new Map<CsvField, number>();
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const m = matchHeader(rows[i]!);
    if (m.has('pin') && m.size > columns.size) {
      columns = m;
      headerIdx = i;
    }
  }
  if (!columns.has('pin')) {
    notes.push('no pin column recognized; using column A');
    columns.set('pin', 0);
  }
  const header = rows[headerIdx] ?? [];
  notes.push(`header row: ${headerIdx + 1}`);
  const ref = (i: number) => (header[i]?.trim() ? header[i]!.trim() : columnLetter(i));
  const profileColumns = Object.fromEntries(
    [...columns].map(([f, i]) => [f, ref(i)]),
  ) as CsvProfile['columns'];
  for (const [f, i] of columns) notes.push(`column ${columnLetter(i)} (${ref(i)}) -> ${f}`);

  const data = rows.slice(headerIdx + 1);
  const valuesOf = (f: CsvField) =>
    columns.has(f) ? distinct(data.map((r) => r[columns.get(f)!] ?? '')) : [];

  const profile: CsvProfile = {
    schema: CSV_PROFILE_SCHEMA_ID,
    delimiter,
    encoding,
    headerRow: headerIdx + 1,
    columns: profileColumns,
  };

  const transforms: NonNullable<CsvProfile['transforms']> = {};
  const pins = valuesOf('pin');
  if (pins.some((p) => /^P[A-Z][ ._-]\d+$/i.test(p) || /^P[A-Z]0\d$/i.test(p))) {
    transforms.pin = [{ pattern: '^[Pp]([A-Za-z])[ ._-]?0*(\\d+)$', replace: 'P$1$2' }];
    notes.push('pin names like PA.9 / PA09 are normalized to PA9');
  }
  if (Object.keys(transforms).length) profile.transforms = transforms;

  const values: NonNullable<CsvProfile['values']> = {};
  const pick = (f: CsvField, table: Record<string, string>) => {
    const present = valuesOf(f);
    const map: Record<string, string> = {};
    for (const v of present) {
      const hit = Object.entries(table).find(([k]) => k.toLowerCase() === v.toLowerCase());
      if (hit && hit[1] !== v) map[v] = hit[1];
    }
    if (Object.keys(map).length) values[f] = map;
  };
  pick('init', { '0': 'low', '1': 'high', lo: 'low', hi: 'high', l: 'low', h: 'high' });
  pick('pull', {
    pu: 'up',
    pd: 'down',
    'pull-up': 'up',
    'pull-down': 'down',
    pullup: 'up',
    pulldown: 'down',
    '-': 'none',
    no: 'none',
    nopull: 'none',
  });
  pick('output', { pp: 'push-pull', od: 'open-drain', 'push pull': 'push-pull', 'open drain': 'open-drain' });
  pick('speed', { 'very high': 'very-high', veryhigh: 'very-high', med: 'medium' });
  pick('function', {
    output: 'GPIO_Output',
    out: 'GPIO_Output',
    gpo: 'GPIO_Output',
    'gpio output': 'GPIO_Output',
    input: 'GPIO_Input',
    in: 'GPIO_Input',
    gpi: 'GPIO_Input',
    'gpio input': 'GPIO_Input',
    analog: 'GPIO_Analog',
    interrupt: 'GPIO_EXTI',
    exti: 'GPIO_EXTI',
    irq: 'GPIO_EXTI',
  });
  if (Object.keys(values).length) {
    profile.values = values;
    notes.push(`value maps for: ${Object.keys(values).join(', ')}`);
  }
  return { profile, notes };
}

export function profileToYaml(guess: ProfileGuess, csvName: string): string {
  return (
    `# CSV mapping profile guessed by \`pinmapr import csv ${csvName} --init-profile\`.\n` +
    guess.notes.map((n) => `#   ${n}\n`).join('') +
    '# Review the column mapping, transforms and value maps, then run the import with --profile.\n' +
    stringify(guess.profile, { lineWidth: 0 })
  );
}
