import { Value } from '@sinclair/typebox/value';
import { CSV_FIELDS, CsvProfile, GPIO_FUNCTIONS, TODO, type CsvField, type Device } from '@pinmapr/model';
import { DeviceIndex, formatScalar } from '@pinmapr/core';
import { columnIndex, decode, parseCsv } from './csv';

export class ImportError extends Error {}

export function checkProfile(raw: unknown, file = 'profile'): CsvProfile {
  const first = Value.Errors(CsvProfile, raw).First();
  if (first) throw new ImportError(`${file}: ${first.path || '/'}: ${first.message}`);
  const profile = raw as CsvProfile;
  for (const [field, list] of Object.entries(profile.transforms ?? {})) {
    for (const t of list ?? []) {
      try {
        new RegExp(t.pattern);
      } catch {
        throw new ImportError(`${file}: transforms.${field}: invalid regular expression ${t.pattern}`);
      }
    }
  }
  return profile;
}

export type RowStatus = 'imported' | 'todo' | 'skipped' | 'filtered';

export interface RowOutcome {
  /** 1-based row number in the file. */
  row: number;
  status: RowStatus;
  signal?: string;
  messages: string[];
}

export interface ImportInput {
  bytes: Uint8Array;
  fileName: string;
  profile: CsvProfile;
  device: Device;
  /** `<pack>@<version>` for `device.pack`. */
  pack: string;
  integrity?: string | undefined;
  boardName: string;
  reportName: string;
}

export interface ImportResult {
  boardText: string;
  report: string;
  rows: RowOutcome[];
  emptyRows: number;
}

const ELECTRICAL: Partial<Record<CsvField, readonly string[]>> = {
  pull: ['none', 'up', 'down'],
  speed: ['low', 'medium', 'high', 'very-high'],
  output: ['push-pull', 'open-drain'],
  init: ['low', 'high'],
};

/** Logical name from free text: `Debug UART` → `debug_uart`. */
export function logicalName(text: string, fallback: string): string {
  const name = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!name) return fallback;
  return /^[a-z]/.test(name) ? name : `n_${name}`;
}

interface ImportedSignal {
  name: string;
  fields: [string, string][];
  peripheral?: string;
}

export function importCsv(input: ImportInput): ImportResult {
  const { profile, device } = input;
  const index = new DeviceIndex(device);
  const rows = parseCsv(decode(input.bytes, profile.encoding), profile.delimiter);
  const header = rows[profile.headerRow - 1];
  if (!header) throw new ImportError(`${input.fileName} has no row ${profile.headerRow} (headerRow).`);

  const columns = new Map<CsvField, number>();
  for (const field of CSV_FIELDS) {
    const ref = profile.columns[field];
    if (ref === undefined) continue;
    const byName = header.findIndex((h) => h.trim().toLowerCase() === ref.trim().toLowerCase());
    const col = byName >= 0 ? byName : columnIndex(ref);
    if (col === undefined) {
      throw new ImportError(`Column '${ref}' for ${field} is not in the header row (${header.join(' | ')}).`);
    }
    columns.set(field, col);
  }

  const transform = (field: CsvField, value: string): string => {
    let v = value.trim();
    for (const t of profile.transforms?.[field] ?? []) v = v.replace(new RegExp(t.pattern), t.replace);
    const mapped = profile.values?.[field]?.[v];
    if (mapped !== undefined) v = mapped;
    if (v === '' && profile.defaults?.[field] !== undefined) v = profile.defaults[field]!;
    return v;
  };

  const outcomes: RowOutcome[] = [];
  const groups = new Map<string, ImportedSignal[]>();
  let emptyRows = 0;

  for (let r = profile.headerRow; r < rows.length; r++) {
    const cells = rows[r]!;
    const rowNo = r + 1;
    if (cells.every((c) => c.trim() === '')) {
      emptyRows++;
      continue;
    }
    const raw = Object.fromEntries([...columns].map(([f, c]) => [f, cells[c] ?? ''])) as Record<
      CsvField,
      string
    >;
    const v = Object.fromEntries(CSV_FIELDS.map((f) => [f, transform(f, raw[f] ?? '')])) as Record<
      CsvField,
      string
    >;

    const filter = (profile.filters ?? []).find(
      (f) =>
        (f.include !== undefined && !new RegExp(f.include).test(v[f.field])) ||
        (f.exclude !== undefined && new RegExp(f.exclude).test(v[f.field])),
    );
    if (filter) {
      outcomes.push({
        row: rowNo,
        status: 'filtered',
        messages: [
          `filtered by ${filter.field} ${filter.include !== undefined ? `include /${filter.include}/` : `exclude /${filter.exclude}/`}: '${v[filter.field]}'`,
        ],
      });
      continue;
    }

    const messages: string[] = [];
    const pinDef = index.pin(v.pin);
    if (pinDef && pinDef.type !== 'io' && v.function === '' && v.signal === '') {
      outcomes.push({
        row: rowNo,
        status: 'skipped',
        messages: [`no signal on ${pinDef.type} pin ${v.pin}`],
      });
      continue;
    }
    if (v.pin === '' && v.function === '' && v.signal === '') {
      outcomes.push({ row: rowNo, status: 'skipped', messages: ['no pin, signal or function'] });
      continue;
    }

    let pin = v.pin;
    if (!pinDef) {
      messages.push(
        v.pin === '' ? 'pin is empty' : `pin '${raw.pin.trim()}' does not exist on ${device.part}`,
      );
      pin = TODO;
    }
    let fn = v.function;
    let peripheral: string | undefined;
    if ((GPIO_FUNCTIONS as readonly string[]).includes(fn)) {
      // fine
    } else if (fn !== '' && index.signalPins.has(fn)) {
      peripheral = index.signalPins.get(fn)![0]!.signals.find((s) => s.name === fn)?.peripheral;
    } else {
      messages.push(
        fn === ''
          ? 'function is empty'
          : `function '${raw.function.trim()}' is not a signal of ${device.part}`,
      );
      fn = TODO;
    }

    const groupName = logicalName(v.group, peripheral ? peripheral.toLowerCase() : 'imported');
    const list = groups.get(groupName) ?? [];
    let name = logicalName(v.signal, pin !== TODO ? pin.toLowerCase() : `row_${rowNo}`);
    if (list.some((s) => s.name === name)) {
      let i = 2;
      while (list.some((s) => s.name === `${name}_${i}`)) i++;
      messages.push(`name '${name}' already used in ${groupName}; renamed to ${name}_${i}`);
      name = `${name}_${i}`;
    }

    const fields: [string, string][] = [
      ['pin', pin],
      ['function', fn],
    ];
    for (const field of ['pull', 'speed', 'output', 'init'] as const) {
      const value = v[field];
      if (value === '') continue;
      if (!ELECTRICAL[field]!.includes(value)) {
        messages.push(
          `${field} '${raw[field].trim()}' is not one of ${ELECTRICAL[field]!.join(', ')}; left out`,
        );
        continue;
      }
      fields.push([field, value]);
    }
    if (fn === 'GPIO_Output' && !fields.some(([k]) => k === 'init')) messages.push('output without init');
    const notes = [v.note];
    if (pin === TODO && v.pin !== '') notes.push(`original pin: ${raw.pin.trim()}`);
    if (fn === TODO && v.function !== '') notes.push(`original function: ${raw.function.trim()}`);
    const note = notes.filter(Boolean).join('; ');
    if (note) fields.push(['note', note]);

    list.push({ name, fields, ...(peripheral ? { peripheral } : {}) });
    groups.set(groupName, list);
    const status: RowStatus = pin === TODO || fn === TODO ? 'todo' : 'imported';
    outcomes.push({ row: rowNo, status, signal: `${groupName}.${name}`, messages });
  }

  return {
    boardText: renderBoard(input, groups),
    report: renderReport(input, outcomes, emptyRows),
    rows: outcomes,
    emptyRows,
  };
}

function renderBoard(input: ImportInput, groups: Map<string, ImportedSignal[]>): string {
  const lines = [
    `# Imported from ${input.fileName} by \`pinmapr import csv\`.`,
    `# Review every TODO and ${input.reportName} before using this board.`,
    'schema: pinmapr/board-1',
    '',
    'board:',
    `  name: ${formatScalar(input.boardName, false)}`,
    '',
    'device:',
    `  part: ${input.device.part}`,
    `  pack: ${input.pack}`,
  ];
  if (input.integrity) lines.push(`  integrity: ${input.integrity}`);
  lines.push('', 'groups:');
  let first = true;
  for (const [group, signals] of groups) {
    if (!first) lines.push('');
    first = false;
    lines.push(`  ${group}:`);
    const peripherals = new Set(signals.map((s) => s.peripheral).filter((p) => p !== undefined));
    const only = [...peripherals][0];
    if (peripherals.size === 1 && only && !/^(ADC|DAC|COMP|OPAMP|RCC|DEBUG|PWR|RTC)/.test(only)) {
      lines.push(`    peripheral: ${only}`);
    }
    lines.push('    signals:');
    for (const s of signals) {
      const body = s.fields.map(([k, v]) => `${k}: ${formatScalar(v, true)}`).join(', ');
      lines.push(`      ${s.name}: { ${body} }`);
    }
  }
  return lines.join('\n') + '\n';
}

const md = (s: string) => s.replace(/\|/g, '\\|');

function renderReport(input: ImportInput, rows: RowOutcome[], emptyRows: number): string {
  const count = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  const lines = [
    `# Import report: ${input.fileName}`,
    '',
    `Device ${input.device.part} (${input.device.package}). Every row after the header row is listed below.`,
    '',
    `- imported: ${count('imported')}`,
    `- imported with TODO: ${count('todo')}`,
    `- skipped (no signal): ${count('skipped')}`,
    `- filtered by the profile: ${count('filtered')}`,
    `- empty rows: ${emptyRows}`,
    '',
    '| Row | Outcome | Signal | Details |',
    '| ---: | --- | --- | --- |',
    ...rows.map((r) => `| ${r.row} | ${r.status} | ${r.signal ?? ''} | ${md(r.messages.join('; '))} |`),
    '',
  ];
  return lines.join('\n');
}
