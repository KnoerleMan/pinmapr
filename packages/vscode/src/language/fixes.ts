import {
  editBoard,
  EditError,
  RULES,
  type BoardOperation,
  type Diagnostic,
  type TextEdit,
  type ValidationResult,
} from '@pinmapr/core';
import { BoardInfo, TODO } from './board-info';

export interface QuickFix {
  title: string;
  edits: TextEdit[];
  /** The fix the editor offers first (e.g. for "auto fix"). */
  preferred?: boolean;
}

/** Rules whose diagnostics can be fixed by moving the signal to another pin. */
const MOVE_RULES = new Set([
  'pin-unknown',
  'pin-conflict',
  'signal-unavailable',
  'reserved-used',
  'system-pin',
  'not-5v-tolerant',
]);
const MAX_MOVES = 5;
export const IGNORE_REASON_PLACEHOLDER = 'TODO: explain why this is intended';

function fix(text: string, title: string, op: BoardOperation, preferred = false): QuickFix | undefined {
  try {
    const { edits } = editBoard(text, op);
    return edits.length ? { title, edits, preferred } : undefined;
  } catch (e) {
    if (e instanceof EditError) return undefined;
    throw e;
  }
}

export function quickFixes(text: string, diagnostic: Diagnostic, result: ValidationResult): QuickFix[] {
  const info = new BoardInfo(result);
  const signal = info.signalById(diagnostic.signal);
  if (!signal) return [];
  const { group, name } = signal;
  const out: (QuickFix | undefined)[] = [];

  if (MOVE_RULES.has(diagnostic.rule) && signal.function && signal.function !== TODO) {
    const { free } = info.pinsFor(signal.function, signal);
    free
      .filter((p) => p !== signal.pinName)
      .slice(0, MAX_MOVES)
      .forEach((pin, i) =>
        out.push(
          fix(text, `Move ${signal.id} to ${pin} (free)`, { op: 'moveSignal', group, name, pin }, i === 0),
        ),
      );
  }

  if (diagnostic.rule === 'output-init-missing') {
    out.push(
      fix(
        text,
        `Add init: low to ${signal.id}`,
        { op: 'setProperty', group, name, property: 'init', value: 'low' },
        true,
      ),
    );
    out.push(
      fix(text, `Add init: high to ${signal.id}`, {
        op: 'setProperty',
        group,
        name,
        property: 'init',
        value: 'high',
      }),
    );
  }

  if (diagnostic.rule === 'i2c-push-pull') {
    out.push(
      fix(
        text,
        `Set output: open-drain on ${signal.id}`,
        { op: 'setProperty', group, name, property: 'output', value: 'open-drain' },
        true,
      ),
    );
  }

  const rule = RULES.find((r) => r.id === diagnostic.rule);
  if (rule && !rule.fixed) {
    out.push(
      fix(text, `Ignore ${diagnostic.rule} for ${signal.id} (with reason)`, {
        op: 'setIgnore',
        group,
        name,
        rule: diagnostic.rule,
        reason: IGNORE_REASON_PLACEHOLDER,
      }),
    );
  }
  return out.filter((f): f is QuickFix => f !== undefined);
}
