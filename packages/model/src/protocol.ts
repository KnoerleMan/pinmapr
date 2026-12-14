/**
 * Message protocol between the VS Code extension host and the board editor webview.
 * The TextDocument is the only model: the webview renders `state` and sends `edit` operations; the host
 * applies them as minimal text edits. Messages are validated on receipt with these schemas.
 */
import { Type, type Static } from '@sinclair/typebox';

export const SIGNAL_PROPERTIES = [
  'pin',
  'function',
  'pull',
  'speed',
  'output',
  'init',
  'note',
  'fiveVolt',
] as const;
export const SignalProperty = Type.Union(SIGNAL_PROPERTIES.map((p) => Type.Literal(p)));
export type SignalProperty = Static<typeof SignalProperty>;

const Name = Type.String({ minLength: 1 });
/** Group and signal names (as `LogicalName` in the board schema). */
const LogicalNameT = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_]*$' });
const Scalar = Type.Union([Type.String(), Type.Boolean()]);

/** Targeted board edits. Applied by `core.editBoard`; every operation changes as few lines as possible. */
export const EditOperation = Type.Union([
  Type.Object(
    {
      op: Type.Literal('assignSignal'),
      group: Name,
      name: Name,
      pin: Name,
      function: Name,
      properties: Type.Optional(
        Type.Partial(
          Type.Object(
            { pull: Scalar, speed: Scalar, output: Scalar, init: Scalar, note: Scalar, fiveVolt: Scalar },
            { additionalProperties: false },
          ),
        ),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { op: Type.Literal('moveSignal'), group: Name, name: Name, pin: Name },
    { additionalProperties: false },
  ),
  Type.Object({ op: Type.Literal('removeSignal'), group: Name, name: Name }, { additionalProperties: false }),
  Type.Object(
    { op: Type.Literal('changePeripheral'), group: Name, peripheral: Type.Union([Name, Type.Null()]) },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      op: Type.Literal('setProperty'),
      group: Name,
      name: Name,
      property: SignalProperty,
      value: Type.Union([Scalar, Type.Null()]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      op: Type.Literal('setIgnore'),
      group: Name,
      name: Name,
      rule: Name,
      reason: Type.Union([Name, Type.Null()]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { op: Type.Literal('setReserved'), pin: Name, reason: Type.Union([Name, Type.Null()]) },
    { additionalProperties: false },
  ),
  Type.Object(
    { op: Type.Literal('renameSignal'), group: Name, name: Name, to: LogicalNameT },
    { additionalProperties: false },
  ),
  Type.Object(
    { op: Type.Literal('renameGroup'), group: Name, to: LogicalNameT },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      op: Type.Literal('addGroup'),
      group: LogicalNameT,
      peripheral: Type.Optional(Type.Union([Name, Type.Null()])),
      note: Type.Optional(Type.Union([Name, Type.Null()])),
    },
    { additionalProperties: false },
  ),
  Type.Object({ op: Type.Literal('removeGroup'), group: Name }, { additionalProperties: false }),
  /** Move a signal (with its comments) into another group; `to` is created if it does not exist. */
  Type.Object(
    { op: Type.Literal('moveSignalToGroup'), group: Name, name: Name, to: LogicalNameT },
    { additionalProperties: false },
  ),
  /** Board-level default of an electrical property (`null` removes it). */
  Type.Object(
    {
      op: Type.Literal('setDefault'),
      property: Type.Union([Type.Literal('pull'), Type.Literal('speed'), Type.Literal('output')]),
      value: Type.Union([Name, Type.Null()]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { op: Type.Literal('setGroupNote'), group: Name, note: Type.Union([Name, Type.Null()]) },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      op: Type.Literal('setDevice'),
      field: Type.Union([Type.Literal('part'), Type.Literal('pack'), Type.Literal('integrity')]),
      value: Name,
    },
    { additionalProperties: false },
  ),
]);
export type EditOperation = Static<typeof EditOperation>;

// --- host → webview --------------------------------------------------------------------------------

export interface DeviceSignalView {
  name: string;
  kind: 'af' | 'analog' | 'system' | 'gpio';
  af: number | null;
  peripheral: string | null;
}

export interface DevicePinView {
  name: string;
  position: string;
  type: string;
  /** Functions a board may use on this pin (GPIO modes first), as offered by `core`. */
  functions: string[];
  signals: DeviceSignalView[];
  ioStructure: string | null;
  fiveVoltTolerant: boolean | null;
}

/** Device data for the editor: sent once, and again when the vendored device file changes. */
export interface DeviceView {
  part: string;
  package: string;
  pins: DevicePinView[];
  /** Peripheral instance → type. */
  peripherals: Record<string, string>;
}

export interface DiagnosticView {
  rule: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  signal: string | null;
  group: string | null;
  /** 1-based line in the board file. */
  line: number;
}

export interface SignalView {
  id: string;
  group: string;
  name: string;
  pin: string;
  function: string;
  /** Effective values (explicit or from `defaults`). */
  af: number | null;
  mode: string;
  pull: string;
  speed: string;
  output: string;
  init: string | null;
  note: string | null;
  /** Properties written on the signal itself (the rest come from `defaults`). */
  explicit: string[];
  ignore: Record<string, string>;
  /** Byte offset of the signal in the file, for "show in text editor". */
  offset: number;
}

export interface GroupView {
  name: string;
  peripheral: string | null;
  note: string | null;
  signals: SignalView[];
}

export interface BoardState {
  /** Board file name (without directory). */
  file: string;
  /** Document version the state was computed from. */
  version: number;
  name: string | null;
  part: string | null;
  groups: GroupView[];
  reserved: { pin: string; reason: string }[];
  /** Board-level `defaults` as written (null: not set, the built-in value applies). */
  defaults: { pull: string | null; speed: string | null; output: string | null };
  diagnostics: DiagnosticView[];
  /** Why the board cannot be shown as a table (YAML syntax error, not a board). */
  problem: string | null;
}

export type HostMessage =
  | { type: 'device'; device: DeviceView | null }
  | { type: 'state'; state: BoardState }
  | { type: 'editFailed'; message: string }
  /** Whether the board document has unsaved changes. */
  | { type: 'dirty'; dirty: boolean }
  | { type: 'focus'; signal?: string; pin?: string };

// --- webview → host --------------------------------------------------------------------------------

export const WebviewMessage = Type.Union([
  Type.Object({ type: Type.Literal('ready'), protocol: Type.Number() }, { additionalProperties: false }),
  Type.Object({ type: Type.Literal('edit'), operation: EditOperation }, { additionalProperties: false }),
  Type.Object(
    { type: Type.Literal('edits'), operations: Type.Array(EditOperation, { minItems: 1 }) },
    { additionalProperties: false },
  ),
  Type.Object(
    { type: Type.Literal('showText'), offset: Type.Integer({ minimum: 0 }) },
    { additionalProperties: false },
  ),
  /** Run an extension command for this board (header buttons of the editor). */
  Type.Object(
    {
      type: Type.Literal('command'),
      command: Type.Union([
        Type.Literal('generate'),
        Type.Literal('showCodePreview'),
        Type.Literal('openText'),
        Type.Literal('save'),
      ]),
    },
    { additionalProperties: false },
  ),
]);
export type WebviewMessage = Static<typeof WebviewMessage>;
