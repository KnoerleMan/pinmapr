import {
  CONTEXT_SCHEMA_ID,
  type Context,
  type ContextGroup,
  type ContextPin,
  type ContextSignal,
} from '@pinmapr/model';
import { hashInputs, hasErrors, type ResolvedSignal, type ValidationResult } from '@pinmapr/core';

export class ContextError extends Error {}

export interface ContextInput {
  result: ValidationResult;
  /** Board file name without directory, written to the context. */
  boardFile: string;
  boardText: string;
  deviceText: string;
  /** Additional inputs that influence the output (e.g. the template); they change `hash`. */
  extraInputs?: Record<string, string>;
}

function toSignal(s: ResolvedSignal): ContextSignal {
  return {
    id: s.id,
    name: s.name,
    group: s.group,
    pin: s.pinName,
    port: s.pin?.port ?? null,
    index: s.pin?.index ?? null,
    position: s.pin?.position ?? null,
    function: s.function,
    kind: s.signal?.kind ?? null,
    mode: s.mode,
    af: s.af,
    peripheral: s.peripheral,
    pull: s.pull,
    speed: s.speed,
    output: s.output,
    init: s.init,
    note: s.raw.note ?? null,
  };
}

/** Normalize line endings so that the hash does not depend on git's autocrlf setting. */
const lf = (text: string) => text.replace(/\r\n/g, '\n');

/** Build the generator context `pinmapr-context/1`. Throws ContextError if the board has errors. */
export function buildContext(input: ContextInput): Context {
  const { result } = input;
  const board = result.loaded.board;
  const device = result.device;
  if (!board || !device || hasErrors(result.diagnostics)) {
    const n = result.diagnostics.filter((d) => d.severity === 'error').length;
    throw new ContextError(
      `${input.boardFile} has ${n} error(s); run \`pinmapr validate\` and fix them first.`,
    );
  }
  const inputs: Record<string, string> = { board: lf(input.boardText), device: lf(input.deviceText) };
  for (const [k, v] of Object.entries(input.extraInputs ?? {})) inputs[`extra:${k}`] = lf(v);

  const signals = result.signals.map(toSignal);
  const groups: ContextGroup[] = Object.entries(board.groups).map(([name, g]) => ({
    name,
    peripheral: g.peripheral ?? null,
    note: g.note ?? null,
    signals: signals.filter((s) => s.group === name),
  }));
  const byPin = new Map<string, string>();
  for (const s of signals) if (!byPin.has(s.pin)) byPin.set(s.pin, s.id);
  const reserved = board.reserved ?? {};
  const pins: ContextPin[] = device.pins.map((p) => ({
    name: p.name,
    position: p.position,
    type: p.type,
    port: p.port ?? null,
    index: p.index ?? null,
    signal: byPin.get(p.name) ?? null,
    reserved: reserved[p.name] ?? null,
  }));

  return {
    schema: CONTEXT_SCHEMA_ID,
    hash: hashInputs(inputs),
    board: {
      name: board.board.name,
      revision: board.board.revision ?? null,
      designator: board.board.designator ?? null,
      description: board.board.description ?? null,
      file: input.boardFile,
    },
    device: {
      part: device.part,
      package: device.package,
      vendor: device.vendor,
      family: device.family,
      pack: board.device.pack,
    },
    groups,
    signals,
    pins,
    reserved: Object.entries(reserved).map(([pin, reason]) => ({ pin, reason })),
  };
}
