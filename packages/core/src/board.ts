import { Value, type ValueError } from '@sinclair/typebox/value';
import { Board, BOARD_SCHEMA_ID, type BoardGroup, type BoardSignal } from '@pinmapr/model';
import type { Diagnostic } from './diagnostics';
import { SourceDoc, type YamlPath } from './yaml-doc';

export interface LoadedBoard {
  file: string;
  source: SourceDoc;
  /**
   * The board as far as it is usable: groups and signals that are structurally broken are left out
   * (they carry `schema` diagnostics). Undefined if the file is not a board at all.
   */
  board: Board | undefined;
  diagnostics: Diagnostic[];
}

const decodePointer = (pointer: string): string[] =>
  pointer
    .split('/')
    .slice(1)
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));

function schemaMessage(error: ValueError): string {
  const field = error.path.split('/').pop() || 'document';
  const schema = error.schema as { anyOf?: { const?: unknown }[]; const?: unknown; pattern?: string };
  if (error.message === 'Unexpected property') return `Unknown field '${field}'.`;
  if (schema.anyOf?.every((s) => s.const !== undefined)) {
    return `Invalid value for '${field}': expected one of ${schema.anyOf.map((s) => String(s.const)).join(', ')}.`;
  }
  if (schema.const !== undefined) return `Invalid value for '${field}': expected '${String(schema.const)}'.`;
  if (error.value === undefined) return `Missing required field '${field}'.`;
  if (schema.pattern && field !== 'document') {
    return `Invalid value for '${field}': does not match ${schema.pattern}.`;
  }
  return `Invalid value for '${field}': ${error.message.charAt(0).toLowerCase()}${error.message.slice(1)}.`;
}

/** Parse a board file. Never throws; problems become diagnostics with source ranges. */
export function loadBoard(text: string, file: string): LoadedBoard {
  const source = new SourceDoc(text);
  const diagnostics: Diagnostic[] = [];
  for (const err of source.doc.errors) {
    diagnostics.push({
      rule: 'yaml-syntax',
      severity: 'error',
      message: err.message.split('\n')[0]!,
      file,
      range: source.range(err.pos[0], err.pos[1]),
    });
  }
  if (source.doc.errors.length) return { file, source, board: undefined, diagnostics };

  const raw: unknown = source.doc.toJS();
  const seen = new Set<string>();
  const brokenPaths: string[][] = [];
  for (const error of Value.Errors(Board, raw)) {
    if (seen.has(error.path)) continue;
    seen.add(error.path);
    const path = decodePointer(error.path);
    brokenPaths.push(path);
    const missing = error.value === undefined;
    diagnostics.push({
      rule: 'schema',
      severity: 'error',
      message: schemaMessage(error),
      file,
      range: missing
        ? source.keyRange(path)
        : error.message === 'Unexpected property'
          ? source.keyRange(path)
          : source.valueRange(path),
    });
  }

  return { file, source, board: usableBoard(raw, brokenPaths), diagnostics };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Keep everything that is not inside a broken group/signal so that rules can still run. */
function usableBoard(raw: unknown, broken: string[][]): Board | undefined {
  if (!isObject(raw) || !isObject(raw['device']) || typeof raw['device']['part'] !== 'string')
    return undefined;
  const isBroken = (path: YamlPath) =>
    broken.some((b) => b.length >= path.length && path.every((p, i) => b[i] === p));
  const groups: Record<string, BoardGroup> = {};
  if (isObject(raw['groups'])) {
    for (const [gName, g] of Object.entries(raw['groups'])) {
      if (!isObject(g)) continue;
      const signals: Record<string, BoardSignal> = {};
      if (isObject(g['signals'])) {
        for (const [sName, s] of Object.entries(g['signals'])) {
          if (!isObject(s) || isBroken(['groups', gName, 'signals', sName])) continue;
          signals[sName] = s as unknown as BoardSignal;
        }
      }
      const group: BoardGroup = { signals };
      if (typeof g['peripheral'] === 'string' && !isBroken(['groups', gName, 'peripheral'])) {
        group.peripheral = g['peripheral'];
      }
      if (typeof g['note'] === 'string') group.note = g['note'];
      groups[gName] = group;
    }
  }
  const board = { ...(raw as unknown as Board), groups };
  if (!isObject(raw['board'])) board.board = { name: '' };
  if (raw['defaults'] !== undefined && (!isObject(raw['defaults']) || isBroken(['defaults'])))
    delete board.defaults;
  if (raw['reserved'] !== undefined && !isObject(raw['reserved'])) delete board.reserved;
  return board;
}

export interface NewBoard {
  name: string;
  part: string;
  pack: string;
  integrity: string;
  designator?: string;
}

/** Text of a new, empty board file (valid, no diagnostics). */
export function newBoardText(b: NewBoard): string {
  return [
    `schema: ${BOARD_SCHEMA_ID}`,
    '',
    'board:',
    `  name: ${b.name}`,
    ...(b.designator ? [`  designator: ${b.designator}`] : []),
    '',
    'device:',
    `  part: ${b.part}`,
    `  pack: ${b.pack}`,
    `  integrity: ${b.integrity}`,
    '',
    'defaults:',
    '  pull: none',
    '  speed: low',
    '  output: push-pull',
    '',
    'reserved: {}',
    '',
    'groups: {}',
    '',
  ].join('\n');
}
